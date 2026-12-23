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
 *   caseking, infomax, alternate, 1fodiscount : la catégorie est lue dans l'adresse ;
 *   rueducommerce : sitemap des produits vendus par la boutique (celui des vendeurs tiers
 *              n'est jamais lu), catégorie lue dans le fil d'Ariane ;
 *   galaxus  : 305 sitemaps, lus par petits groupes ; catégorie à la fin de l'adresse ;
 *   ldlc     : pour l'instant, rafraîchissement des fiches LDLC déjà présentes
 *              dans offers.json (prix et stock lus dans le JSON-LD).
 *
 * Même produit dans deux boutiques : code-barres d'abord, puis numéro d'article Alternate, puis nom.
 * Les boutiques avancent en même temps, avec une seule requête à la fois chez chacune.
 * À l'enregistrement, les fichiers sont relus et seuls nos ajouts sont remis dedans :
 * les prix lus entre-temps par le relevé continu ne sont pas perdus.
 *
 * Usage :
 *   node scripts/crawl-sitemaps.mjs                         (passage complet : 8 min max, 80 pages/boutique)
 *   node scripts/crawl-sitemaps.mjs --dry-run --max-pages=8 --minutes=1
 *   node scripts/crawl-sitemaps.mjs --shops=cybertek,grosbill --max-pages=60 --minutes=5
 *   bun scripts/crawl-sitemaps.mjs --no-refresh --minutes=20 --max-pages=400   (nouveautés seulement)
 * Options : --dossier=D --etat=FICHIER --shops=... --minutes=N --max-pages=N --gap-ms=N --max-new=N
 *           --refresh-share=0.5 --no-refresh --dry-run --force
 */

import { readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractJsonLdOffers, extractJsonLdBlocks, findProductNodes } from './extract-offer.mjs';
import { ddrContredit } from './carte-ddr.mjs';
import { couleurLue } from './boitier-couleurs.mjs';
import { barrettesLues, barrettesOffre } from './ram-barrettes.mjs';
import { inferBulkProduct, matchScore, growthValueOk, offreContreditFiche, MODELES_CONNUS, AIO_TDP } from './update-prices.mjs';
import { prixPlausible } from './bornes-prix.mjs';
import { chacunSonTour } from './ecriture.mjs';
import { creerControlePrix } from './prix-suspects.mjs';
import { codeBarres, articleAlternate, vendeurGalaxus, portGalaxus, indexCodes } from './codes-produits.mjs';
import { textIsNotNew } from '../src/pages/offer-logic.js';
import { lire } from './politesse.mjs';
import { FAMILLES, classerFiche, lireProprietes, trouverMemeModele, categorieDepuisFil, slugFamilles } from './classifieur.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA_DIR = path.join(ROOT, 'dist', 'data');
const cheminsDe = dossier => ({
    components: path.join(dossier, 'components.json'),
    offers: path.join(dossier, 'offers.json'),
    history: path.join(dossier, 'price-history.json'),
    stats: path.join(dossier, 'stats.json')
});
const STATE_PATH = path.join(__dirname, 'sitemap-state.json');
const LIVE_LOG_PATH = path.join(ROOT, 'logs', 'live.log');
// Version du classifieur de noms : à augmenter quand les règles de reconnaissance changent,
// pour que les noms de la file de révision (state.review) soient retentés automatiquement.
const CLASSIFIER_VERSION = 4;

const SHIPPING_ESTIMATE = 8.9;
const CHERS_MS = 7 * 24 * 60 * 60 * 1000; // produit trop cher pour sa puissance : relu après 7 jours
const FETCH_TIMEOUT_MS = 25000;

// Bornes de prix par catégorie.
const PRICE_RANGE = {
    cpu: [20, 12000], gpu: [40, 25000], motherboard: [25, 3000], ram: [8, 26000],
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
    ram: ['type', 'capacityGo', 'speed', 'formFactor'], // nombre de barrettes : null si la page ne le dit pas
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

// Catégorie lue dans l'adresse d'une fiche, boutique par boutique. null : pas un composant, la fiche n'est pas lue.
const plat = texte => {
    let t = String(texte || '');
    try { t = decodeURIComponent(t); } catch { /* adresse mal codée : gardée telle quelle */ }
    return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
};
const PAS_NEUF_RE = /reconditionn|occasion|refurb|b-ware|gebraucht/;
const premier = (regles, texte) => { const l = regles.find(([re]) => re.test(texte)); return l ? { categorie: l[1], sousType: l[2] || null } : null; };

// Caseking : la référence de fin d'adresse commence par la famille (GC = carte graphique...).
// Un suffixe (-A1, -B1) signale un retour client : ces fiches ne sont pas neuves.
const CASEKING_FAMILLES = { GC: 'gpu', MB: 'motherboard', HP: 'cpu', NE: 'psu', SS: 'storage', GE: 'case', CP: 'cooling' };
function lireCaseking(url) {
    if (/caseking\.de\/en\//.test(url)) return null;
    const m = String(url).match(/\/([^/]*)\/([A-Z]{2})[A-Z]{2}-\d+\.html$/);
    if (!m) return null;
    const slug = plat(m[1]);
    if (m[2] === 'ME') return { categorie: /ssd|nvme/.test(slug) ? 'storage' : 'ram', sousType: null };
    if (m[2] === 'WA') return /aio-wasserkuehlung|komplett-wasserkuehlung/.test(slug) ? { categorie: 'cooling', sousType: 'aio' } : null;
    if (m[2] === 'CP') return /kuehler/.test(slug) && !/paste|pad|halterung|kit|rahmen|frame/.test(slug) ? { categorie: 'cooling', sousType: 'air' } : null;
    if (m[2] === 'GE') return /gehaeuse|tower|case/.test(slug) && !/panel|seitenteil|fenster|luefter-|halterung|riser|kabel|filter|cover|rahmen|schiene|kit|adapter/.test(slug) ? { categorie: 'case', sousType: null } : null;
    if (m[2] === 'NE' && !/watt|netzteil/.test(slug)) return null;
    return CASEKING_FAMILLES[m[2]] ? { categorie: CASEKING_FAMILLES[m[2]], sousType: null } : null;
}

// « Marque Modèle Netzteil, ATX 3.1 - 850 Watt, schwarz » : le modèle est avant la virgule, la suite ne donne que
// la puissance, la taille et la couleur.
export function titreCaseking(titre, categorie) {
    if (!['psu', 'case', 'cooling'].includes(categorie)) return titre;
    const propre = enFrancais(titre).replace(/\bPC-boitier\b/gi, ' ').replace(/\b(?:midi|mini|big|dual)-tower(?:-boitier)?\b/gi, ' ')
        .replace(/\b(?:voll|teil|semi)-?modular\b/gi, ' ').replace(/,?\s*\b(?:ATX|PCIe)\s?\d(?:\.\d)?\b/gi, ' ')
        .replace(/,?\s*socket (?:LGA )?[\w/]+(?: et \d+)*/gi, ' ').replace(/(\d+)\s*Watt\b/gi, '$1 W');
    const [tete, ...suite] = propre.split(/,|\s-\s/);
    const utiles = suite.join(' ').match(/\b\d{3,4} W\b|\b(?:120|240|280|360|420) ?mm\b|\b(?:A?RGB|noir|blanc|gris|argent|rouge|bleu|vert)\b/gi) || [];
    return [tete, ...utiles.filter(m => !new RegExp(`\\b${m}\\b`, 'i').test(tete))].join(' ').replace(/\s+/g, ' ').trim();
}
// Sockets : dans la liste de la fiche (« Intel-Sockel: LGA 1700, 1200 »), pas dans le JSON-LD.
export function precisionsCaseking(html, categorie) {
    if (categorie !== 'cooling') return '';
    const lus = [...String(html).matchAll(/Sockel\s*:\s*([^<]{3,200})/g)].map(m => m[1].replace(/\./g, ' '));
    return lus.length ? `socket ${lus.join(' ')}` : '';
}

const INFOMAX_RAYONS = [
    [/^carte-graphique/, 'gpu'], [/^processeur/, 'cpu'], [/^carte-mere/, 'motherboard'], [/^memoire-ram/, 'ram'],
    [/^(ssd-|disque-dur-interne)/, 'storage'], [/^alimentation-pc/, 'psu'], [/^boitier-pc/, 'case'],
    [/^watercooling-aio/, 'cooling', 'aio'], [/^refroidissement-pc/, 'cooling']
];
function lireInfomax(url) {
    const m = String(url).match(/infomaxparis\.com\/fr\/([^/]+)\/\d+-[^/]+\.html$/);
    return m ? premier(INFOMAX_RAYONS, m[1]) : null;
}

// 1FODiscount : /p179356-processeur-amd-ryzen...
const F1OD_TYPES = [
    [/^processeur-/, 'cpu'], [/^carte-graphique-/, 'gpu'], [/^carte-mere-/, 'motherboard'], [/^(kit-)?bar+ettes?-/, 'ram'],
    [/^disque-(ssd|dur-interne)/, 'storage'], [/^alimentation-(atx|sfx|pc)/, 'psu'], [/^boitier-(moyen|mini|grand|micro)/, 'case'],
    [/^kit-watercooling-/, 'cooling', 'aio'], [/^ventilateur-processeur-/, 'cooling', 'air']
];
function lire1fodiscount(url) {
    const m = plat(url).match(/1fodiscount\.com\/p\d+-([^/]+)/);
    return m && !/externe|portable|serveur|so-?dimm/.test(m[1]) ? premier(F1OD_TYPES, m[1]) : null;
}

// Alternate : /MARQUE/nom-type/html/product/numero, le type est à la fin du nom.
const ALTERNATE_TYPES = [
    [/-carte-graphique$/, 'gpu'], [/socket-(am4|am5|1700|1851)-processeur$/, 'cpu'], [/carte-mere/, 'motherboard'], [/-memoire-vive$/, 'ram'],
    [/-ssd$/, 'storage'], [/-alimentation(-pc)?$/, 'psu'], [/-boitier-(midi-tower|mini-tower|big-tower|pc|cube)$/, 'case'],
    [/-watercooling$/, 'cooling', 'aio'], [/-refroidisseur-cpu$/, 'cooling', 'air']
];
function lireAlternate(url) {
    const m = plat(url).match(/alternate\.fr\/[^/]+\/([^/]+)\/html\/product\/\d+$/);
    return m && !/serveur|externe|ventilateur|rack/.test(m[1]) ? premier(ALTERNATE_TYPES, m[1]) : null;
}

// Galaxus : /fr/s1/product/nom-type-numero, le type est à la fin.
const GALAXUS_TYPES = [
    [/-carte-graphique$/, 'gpu'], [/-ventirad-processeur$/, 'cooling', 'air'], [/-processeur$/, 'cpu'], [/-carte-mere$/, 'motherboard'],
    [/-ram$/, 'ram'], [/-ssd$/, 'storage'], [/-alimentation-pc$/, 'psu'], [/-boitier-pc$/, 'case'], [/-water-?cooling$/, 'cooling', 'aio']
];
function lireGalaxus(url) {
    const m = plat(url).match(/galaxus\.fr\/fr\/s1\/product\/(.+)-\d+$/);
    // PHS-memory : barrettes « compatibles avec » un ordinateur précis, pas des kits du commerce.
    return m && !/^phs-memory|serveur|sodimm|so-dimm|supermicro|externe/.test(m[1]) ? premier(GALAXUS_TYPES, m[1]) : null;
}

// Réglages communs des boutiques dont l'adresse donne la catégorie.
const parAdresse = lireAdresse => ({
    urlCategory: url => { const r = lireAdresse(url); return r ? r.categorie : null; },
    urlSousType: url => { const r = lireAdresse(url); return r ? r.sousType : null; },
    discoverCandidate: url => !PAS_NEUF_RE.test(plat(url)) && lireAdresse(url) != null
});

export const SHOPS = {
    caseking: {
        key: 'caseking', merchant: 'Caseking', origin: 'https://www.caseking.de', host: 'caseking.de',
        directSeller: /caseking/i,
        sitemapIndex: 'https://www.caseking.de/sitemap_index.xml',
        sitemapPick: loc => /-product\.xml$/i.test(loc),
        ...parAdresse(lireCaseking),
        titre: titreCaseking,
        precisions: precisionsCaseking
    },
    infomax: {
        key: 'infomax', merchant: 'Infomax', origin: 'https://infomaxparis.com', host: 'infomaxparis.com',
        directSeller: /infomax/i,
        sitemapIndex: 'https://infomaxparis.com/1_fr_0_sitemap.xml',
        ...parAdresse(lireInfomax)
    },
    rueducommerce: {
        key: 'rueducommerce', merchant: 'Rue du Commerce', origin: 'https://www.rueducommerce.fr', host: 'rueducommerce.fr',
        directSeller: /^rue\s*du\s*commerce/i,
        sitemapIndex: 'https://www.rueducommerce.fr/sitemap_index.xml',
        // Produits vendus par la boutique. « product-mktp-... » (vendeurs tiers) n'est jamais lu.
        sitemapPick: loc => /\/products_sitemap\.xml$/i.test(loc),
        urlCategory: () => null,
        discoverCandidate: url => /\/p\/r\d+\.html$/.test(url)
    },
    alternate: {
        key: 'alternate', merchant: 'Alternate', origin: 'https://www.alternate.fr', host: 'alternate.fr',
        directSeller: /alternate/i,
        sitemapIndex: 'https://www.alternate.fr/sitemap.xml.gz',
        sitemapPick: loc => /sitemap_article\d+\.xml/i.test(loc),
        ...parAdresse(lireAlternate)
    },
    '1fodiscount': {
        key: '1fodiscount', merchant: '1FODiscount', origin: 'https://www.1fodiscount.com', host: '1fodiscount.com',
        directSeller: /1\s*fo\s*discount/i,
        sitemapIndex: 'https://www.1fodiscount.com/sitemap.xml',
        ...parAdresse(lire1fodiscount)
    },
    galaxus: {
        key: 'galaxus', merchant: 'Galaxus', origin: 'https://www.galaxus.fr', host: 'galaxus.fr',
        directSeller: /galaxus/i,
        sitemapIndex: 'https://www.galaxus.fr/sitemap/v2/products-sitemap.xml',
        sitemapPick: loc => /products-\d+\.xml$/i.test(loc),
        // 3 millions d'adresses en tout : on lit quelques fichiers par passage et on garde les composants trouvés.
        sitemapsParPassage: 15,
        ...parAdresse(lireGalaxus),
        verifierPage: html => {
            const v = vendeurGalaxus(html);
            return v === 'direct' ? null : v === 'tiers' ? 'vendeur tiers' : 'vendeur inconnu';
        },
        port: portGalaxus
    },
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

const melange = texte => { let h = 2166136261; for (let i = 0; i < texte.length; i++) h = Math.imul(h ^ texte.charCodeAt(i), 16777619); return h >>> 0; };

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
        dossier: typeof args.get('dossier') === 'string' ? path.resolve(args.get('dossier')) : DATA_DIR,
        etat: typeof args.get('etat') === 'string' ? path.resolve(args.get('etat')) : STATE_PATH,
        help: args.has('help') || args.has('h')
    };
}

function usage() {
    console.log(`
HelPConfig - collecte par sitemaps + JSON-LD

  node scripts/crawl-sitemaps.mjs [options]

Options :
  --shops=caseking,infomax,rueducommerce,alternate,1fodiscount,galaxus,topachat,cybertek,grosbill,ldlc
                     boutiques à traiter (défaut : toutes)
  --dossier=D        dossier des données (défaut public/data)
  --etat=FICHIER     fichier d'état (défaut scripts/sitemap-state.json)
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

// Toutes les requêtes passent par politesse.mjs : robots.txt, une requête à la fois par boutique, arrêt au refus.
async function fetchBytes(url, pauseMs) {
    try {
        const page = await lire(url, { timeoutMs: FETCH_TIMEOUT_MS, pauseMs });
        return { status: page.status, buf: Buffer.from(page.bytes), url: page.url };
    } catch (error) {
        if (error.arret) throw new ShopStop(error.message);
        throw error;
    }
}

function bufferToText(buf) {
    if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
        try { return gunzipSync(buf).toString('utf8'); } catch { /* pas du gzip */ }
    }
    return buf.toString('utf8');
}

async function shopFetch(shop, url, pauseMs) {
    const { status, buf } = await fetchBytes(url, pauseMs);
    if (status !== 200) throw new Error(`HTTP ${status}`);
    const text = bufferToText(buf);
    if (text.length < 1000) throw new Error('page vide');
    return text;
}

async function fetchSitemapText(url) {
    const { status, buf } = await fetchBytes(url);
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

const ALLEMAND = [
    [/\b(?:cpu[-\s]?)k[üu]hler\b/gi, 'ventirad'], [/\b(?:aio|komplett)[-\s]wasserk[üu]hlung(?:en)?\b/gi, 'AIO watercooling'],
    [/\b(?:(?:midi|mini|big|full)[-\s]?tower[-\s]?)?geh[äa]use\b/gi, 'boitier'], [/\bnetzteil(?:e)?\b/gi, 'alimentation'],
    [/\b(?:gaming[-\s])?grafikkarte\b/gi, ' '], [/\bmainboard\b/gi, 'carte mere'], [/\barbeitsspeicher\b/gi, 'memoire'],
    [/\bsockel\b/gi, 'socket'], [/\bschwarz\b/gi, 'noir'], [/\bwei(?:ß|ss)(?=$|[^\p{L}])/giu, 'blanc'], [/\bsilber\b/gi, 'argent'],
    [/\bgrau\b/gi, 'gris'], [/\brot\b/gi, 'rouge'], [/\bblau\b/gi, 'bleu'], [/\bgr[üu]n\b/gi, 'vert'],
    [/\bund\b/gi, 'et'], [/\bmit\b/gi, 'avec'], [/\bf[üu]r\b/gi, 'pour'], [/\bohne\b/gi, 'sans']
];
export function enFrancais(texte) {
    let t = String(texte || '').replace(/\b80\s?plus\b/gi, '80 Plus');
    // Traduit seulement un texte allemand : « rot » ou « mit » peuvent faire partie d'un nom ailleurs.
    if (!/schwarz|wei(ß|ss)\b|k[üu]hler|k[üu]hlung|geh[äa]use|netzteil|sockel|mainboard|grafikkarte|\bund\b|\bmit\b/i.test(t)) return t;
    for (const [re, mot] of ALLEMAND) t = t.replace(re, mot);
    return t.replace(/\s+/g, ' ').trim();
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
    // Mots allemands de Caseking et « 80PLUS » collé : même écriture que les autres boutiques.
    offers = offers.map(o => ({ ...o, name: enFrancais(o.name) }));
    if (product) product = { ...product, description: `${enFrancais(product.description)}. ${enFrancais(product.name)}` };
    // Alternate et Galaxus publient la marque à part (« Ryzen 5 5600 » + « AMD ») : on la remet devant le nom.
    offers = offers.map(o => (o.name && o.brand && !normKey(o.name).includes(normKey(o.brand).split(' ')[0]) ? { ...o, name: `${o.brand} ${o.name}` } : o));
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
function reconnaitre(hint, offer, product, sousType, components, shop) {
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
    try { item = inferBulkProduct({ title: buildInferTitle(hint, offer.name, description), categoryHint: hint, url: offer.url, merchant: shop.merchant }); } catch { item = null; }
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
    const ean = codeBarres(offer.gtin);
    if (ean) out.ean = ean;
    if (shop.port) {
        out.shipping = shop.port(out.price);
    } else if (offer.shipping != null && Number.isFinite(Number(offer.shipping))) {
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

// Nom publié par la boutique : même gamme, mais autre produit. Réponse : la raison, ou null.
const EAU_RE = /frostbite|waterforce|hybrid|hydro|liquid|watercool|neptune/i;
const PUCE_RE = /\b([ABHQWXZ]\d{3}[AE]?)([MIT]?)\b/i;
export function autreVersion(product, offre, nom) {
    const ddr = String(nom).match(/\bDDR([345])\b/i);
    const voulu = String(product.ramType || product.type || '').match(/DDR([345])/i);
    if (ddr && voulu && (product.category === 'ram' || product.category === 'motherboard') && ddr[1] !== voulu[1]) return 'autre type de mémoire';
    if (ddrContredit(product, offre)) return 'autre type de mémoire';
    // Carte mère : B850, B850M et B850I sont trois cartes de tailles différentes.
    if (product.category === 'motherboard') {
        const [a, b] = [String(nom).match(PUCE_RE), String(product.name).match(PUCE_RE)];
        if (a && b && a[0].toUpperCase() !== b[0].toUpperCase()) return 'autre carte mère de la gamme';
    }
    // RAM : une barrette seule et un kit de même taille sont deux produits.
    if (product.category === 'ram' && product.modules) {
        const barrettes = barrettesLues(nom, product.capacityGo) || barrettesOffre(offre, product.capacityGo);
        if (barrettes && barrettes !== Number(product.modules)) return 'autre nombre de barrettes';
    }
    // Boîtier : une fiche par couleur.
    if (product.category === 'case') {
        const [a, b] = [couleurLue(nom) || couleurLue(offre && offre.url), product.couleur || couleurLue(product.name)];
        if (a && b && a !== b) return 'autre couleur';
    }
    // Version à eau d'une carte graphique à air.
    if (product.category === 'gpu' && EAU_RE.test(nom) !== EAU_RE.test(product.name)) return 'autre version de la carte';
    return null;
}

function findEquivalent(index, components, item, title, offre = null) {
    const exact = index.get(`${item.category}|${normKey(item.name)}`);
    if (exact) return exact;
    // Comparaison stricte : une offre « A15 » ou « Pro » ne va jamais sur la fiche « A13 » ou simple.
    if (FAMILLES.has(item.category)) return trouverMemeModele(components, item);
    // matchScore compte les mots en trop : le plus petit est la fiche la plus précise.
    let fallback = null;
    let score = Infinity;
    for (const c of components) {
        if (!c || c.category !== item.category) continue;
        try {
            const n = matchScore(c, title || item.name);
            if (n != null && n < score && !autreVersion(c, offre, title || item.name)) { fallback = c; score = n; }
        } catch { /* comparaison ignorée */ }
    }
    return fallback;
}

// Même code-barres, ou même numéro d'article chez Alternate : c'est le même produit, sans comparer les noms.
function memeCode(ctx, hint, offer, url) {
    const ean = codeBarres(offer.gtin);
    const article = articleAlternate(url);
    const trouves = [...((ean && ctx.codes.get(ean)) || []), ...((article && ctx.articles.get(article)) || [])].filter(c => c.category === hint);
    // Une fiche générale (« RTX 5060 Ti 16 Go ») peut porter le même code : la plus précise gagne.
    return trouves.sort((a, b) => String(b.name).length - String(a.name).length)[0] || null;
}

// Fiche sans toutes ses caractéristiques, mais modèle déjà au catalogue : l'offre y est ajoutée.
// Alimentations : la puissance et le rendement doivent être sûrs, donc pas de raccourci.
function dejaAuCatalogue(components, hint, sousType, titre) {
    if (hint === 'psu') return null;
    if (!FAMILLES.has(hint)) return findEquivalent(new Map(), components, { category: hint, name: titre }, titre);
    const name = titre.replace(/\b(?:ventirad|aio watercooling|(?:midi|mini|big)-?tower|boitier)\b/gi, ' ').replace(/(\d{3})\s?mm\b/gi, '$1');
    for (const coolerType of hint === 'cooling' ? (sousType ? [sousType] : ['air', 'aio']) : [undefined]) {
        const c = trouverMemeModele(components, { category: hint, name, coolerType });
        if (c) return c;
    }
    return null;
}

// Offre refusée malgré un produit reconnu : contredit la fiche, ou prix sans rapport avec les autres boutiques.
function offreDouteuse(ctx, product, offre, nom) {
    if (!prixPlausible(product.category, offre.price, product.capacityGo)) return 'prix hors plage';
    if (offreContreditFiche(product, offre)) return 'offre qui contredit la fiche';
    if (ctx.controler(product, offre)) return 'prix démesuré';
    const version = autreVersion(product, offre, nom);
    if (version) return version;
    const autres = (ctx.offers[product.id] || []).filter(o => o && o.stock !== false && o.merchant !== offre.merchant).map(offerTotal).sort((a, b) => a - b);
    if (autres.length) {
        const milieu = autres[autres.length >> 1];
        if (offerTotal(offre) < milieu * 0.4 || offerTotal(offre) > milieu * 2.5) return 'prix trop loin des autres boutiques';
    }
    return null;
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
        if (list[idx].couleur && urlKey(list[idx].url) === urlKey(stamped.url)) stamped.couleur = list[idx].couleur;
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

async function writeTextSafe(filePath, text) {
    const tmp = `${filePath}.crawl.tmp`;
    await writeFile(tmp, text, 'utf8');
    let done = false;
    for (let attempt = 0; attempt < 6 && !done; attempt++) {
        try { await rename(tmp, filePath); done = true; } catch { await sleep(120 + attempt * 120); }
    }
    if (!done) {
        try { await writeFile(filePath, text, 'utf8'); } finally { await rm(tmp, { force: true }).catch(() => {}); }
    }
}

// Relit les fichiers puis y remet seulement nos ajouts (journal). Si un autre script écrit au même moment, on recommence.
async function saveData(ctx) {
    const { chemins, miroir } = ctx;
    const noms = ['components', 'offers', 'history'];
    const dates = () => Promise.all(noms.map(async n => (await stat(chemins[n])).mtimeMs));
    for (let essai = 0; essai < 6; essai++) {
        const avant = await dates();
        const [data, offersFile, historyData] = await Promise.all(noms.map(n => readJson(chemins[n], null)));
        if (!data || !Array.isArray(data.components) || !offersFile || !offersFile.offers || !historyData || !historyData.products) { await sleep(1000); continue; }
        const offers = offersFile.offers;
        const parId = new Map(data.components.map(c => [c.id, c]));
        for (const op of ctx.journal) {
            const produit = parId.get(op.id);
            if (op.type === 'retrait') {
                if (produit) retirerOffreNonNeuve(data, offers, historyData, produit, op.merchant);
            } else if (op.type === 'nouveau') {
                if (produit) continue;
                const neuf = { ...op.product };
                data.components.push(neuf);
                parId.set(op.id, neuf);
                offers[op.id] = [op.offer];
                historyData.products[op.id] = [{ date: op.stamp, price: neuf.price, merchant: op.offer.merchant }];
            } else if (produit) {
                const la = (offers[op.id] || []).find(o => o && o.merchant === op.offer.merchant);
                if (la && la.url === op.offer.url && Date.parse(la.updatedAt) >= Date.parse(op.stamp)) continue; // relue entre-temps
                upsertOffer(offers, historyData, produit, op.offer, op.stamp);
            }
        }
        const stamp = new Date().toISOString();
        data.updatedAt = offersFile.updatedAt = historyData.updatedAt = stamp;
        const merchants = new Set(Object.values(offers).flat().filter(o => o && o.merchant).map(o => o.merchant));
        const stats = { ...(await readJson(chemins.stats, {})), updatedAt: stamp, components: data.components.length, merchants: merchants.size };
        const entries = [[chemins.history, historyData], [chemins.offers, offersFile], [chemins.components, data], [chemins.stats, stats]]
            .map(([f, d]) => [f, JSON.stringify(d) + '\n']);
        const apres = await dates();
        if (apres.some((t, k) => t !== avant[k])) { await sleep(700); continue; }
        for (const [file, text] of entries) {
            await writeTextSafe(file, text);
            if (miroir && existsSync(miroir)) await writeFile(path.join(miroir, path.basename(file)), text, 'utf8').catch(() => {}); // miroir facultatif
        }
        ctx.journal.length = 0;
        return data.components.length;
    }
    throw new Error('un autre script écrit en ce moment : ajouts non enregistrés');
}

async function saveState(state, fichier) {
    await writeTextSafe(fichier, JSON.stringify(state) + '\n');
}

/* ============================================================
   Déroulement
   ============================================================ */

/**
 * Un passage de collecte. Options : voir parseArgs, plus dossier, etat, miroir et marque.
 * arrets : fichier des boutiques qui ont refusé (même format que prix-direct.mjs) ; annule : fonction qui dit d'arrêter.
 * marque : note dans chaque ajout qu'il vient du relevé en ligne (utile à releve-continu.mjs).
 * Réponse : { composants, offres, boutiques } ou null si les données sont illisibles.
 */
export async function collecter(options = {}) {
    const opts = { ...parseArgs([]), ...options };
    const PATHS = cheminsDe(opts.dossier);
    const chezNous = path.resolve(opts.dossier) === DATA_DIR;
    const arrets = opts.arrets ? await readJson(opts.arrets, {}) : {};
    const estArretee = shop => Object.entries(arrets).some(([hote, a]) => hote.replace(/^www\./, '') === shop.host && Date.parse(a.fin) > Date.now());
    const annule = opts.annule || (() => false);

    const data = await readJson(PATHS.components, null);
    const offersFile = await readJson(PATHS.offers, { offers: {} });
    const historyData = await readJson(PATHS.history, { products: {} });
    if (!data || !Array.isArray(data.components)) {
        console.log('components.json illisible : arrêt sans écriture.');
        return null;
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
    if (chezNous && liveActive && !opts.force && !opts.dryRun) {
        console.log('Le relevé direct (logs/live.log) semble actif : ses passages écraseraient les ajouts.');
        console.log('Relancer quand l\'autopilote est arrêté, ou ajouter --force.');
        return null;
    }

    const state = await readJson(opts.etat, {});
    if (!state.shops || typeof state.shops !== 'object') state.shops = {};
    if (!state.classified || typeof state.classified !== 'object') state.classified = {};
    if (!state.review || typeof state.review !== 'object') state.review = {};
    if (!state.chers || typeof state.chers !== 'object') state.chers = {};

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
        data, offers, historyData,
        chemins: PATHS,
        miroir: chezNous ? DIST_DATA_DIR : null,
        journal: [],
        nameIndex: buildNameIndex(data.components),
        codes: indexCodes(data.components, offers),
        articles: new Map(),
        controler: creerControlePrix(data.components, offers),
        opts,
        deadline: Date.now() + opts.minutes * 60000,
        startedAt: Date.now(),
        lues: new Set(), // adresses lues pendant ce passage
        state,
        candidateCache: new Map(),
        log: console.log
    };

    for (const c of data.components) for (const o of offers[c.id] || []) {
        const n = o && articleAlternate(o.url);
        if (!n) continue;
        if (!ctx.articles.has(n)) ctx.articles.set(n, new Set());
        ctx.articles.get(n).add(c);
    }
    // Fiche au nom non reconnu, mais dont le code-barres est maintenant connu : elle est relue.
    for (const [key, v] of Object.entries(state.review)) if (v && v.ean && ctx.codes.has(v.ean)) v.ver = 0;
    // Garde un ajout pour l'enregistrement, et rend son code-barres utilisable tout de suite.
    const noter = (type, product, offer, stamp) => {
        if (opts.marque && type !== 'retrait') offer.enLigne = true;
        ctx.journal.push({ type, id: product.id, product, offer, merchant: offer.merchant, stamp });
        if (offer.ean) ctx.codes.set(offer.ean, (ctx.codes.get(offer.ean) || new Set()).add(product));
    };
    // Enregistrement au fil de l'eau : un arrêt brutal ne perd que les dernières minutes.
    let derniere = Date.now();
    let ecriture = Promise.resolve();
    const enregistrer = force => {
        if (opts.dryRun || (!force && Date.now() - derniere < 2 * 60000)) return ecriture;
        derniere = Date.now();
        ecriture = ecriture.catch(() => {}).then(async () => {
            if (ctx.journal.length) ctx.total = await chacunSonTour(() => saveData(ctx));
            await saveState(state, opts.etat);
        });
        return ecriture;
    };

    // Boutique avec beaucoup de sitemaps : quelques fichiers par passage, les adresses utiles attendent dans l'état.
    async function fileDeSitemaps(shop) {
        const st = state.shops[shop.key] || (state.shops[shop.key] = {});
        const attente = new Set(st.attente || []);
        if (attente.size < opts.maxPages) {
            const fichiers = xmlLocs(await fetchSitemapText(shop.sitemapIndex)).filter(shop.sitemapPick);
            const debut = (Number(st.sitemapCursor) || 0) % Math.max(1, fichiers.length);
            for (let i = 0; i < Math.min(shop.sitemapsParPassage, fichiers.length) && Date.now() < ctx.deadline; i++) {
                const n = (debut + i) % fichiers.length;
                for (const loc of xmlLocs(await fetchSitemapText(fichiers[n]))) if (shop.discoverCandidate(loc)) attente.add(loc);
                st.sitemapCursor = (n + 1) % fichiers.length;
            }
        }
        st.attente = [...attente];
        return st.attente.map(loc => ({ loc, lastmod: null }));
    }

    // Liste des fiches à découvrir pour une boutique (sitemap -> URL filtrées).
    async function candidatesFor(shop) {
        if (ctx.candidateCache.has(shop.key)) return ctx.candidateCache.get(shop.key);
        let list = [];
        try {
            const entries = shop.sitemapsParPassage ? await fileDeSitemaps(shop) : await collectSitemapEntries(shop, shop.sitemapIndex);
            const seen = new Set();
            for (const e of entries) {
                if (!e.loc || seen.has(e.loc)) continue;
                if (shop.discoverCandidate && !shop.discoverCandidate(e.loc)) continue;
                seen.add(e.loc);
                list.push(e);
            }
            // Ordre mélangé mais toujours le même : chaque passage touche toutes les marques, pas seulement la lettre A.
            // Alternate : d'abord les articles déjà connus sur alternate.de, reliés sans erreur possible.
            const connu = loc => (ctx.articles.has(articleAlternate(loc)) ? 0 : 1);
            list.sort((a, b) => connu(a.loc) - connu(b.loc) || melange(a.loc) - melange(b.loc));
        } catch (error) {
            if (error instanceof ShopStop) throw error;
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
        const gap = () => enregistrer(false); // l'attente entre deux fiches est faite par politesse.mjs
        const canGo = () => !annule() && stats.pages < opts.maxPages && Date.now() < ctx.deadline && !stats.stopped;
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
                    html = await shopFetch(shop, offer.url, opts.gapMs);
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
                        noter('retrait', product, { merchant: shop.merchant }, stampNow());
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
                if (offer.promos) pick.promos = offer.promos;
                noter('offre', product, pick, pick.updatedAt);
                upsertOffer(offers, historyData, product, pick, pick.updatedAt);
                if (before !== after) stats.refreshed++;
                stats.refreshOk++;
                await gap();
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
                    if (Date.now() - (state.chers[key] || 0) < CHERS_MS) continue;
                    dejaLues.add(key);
                    ctx.lues.add(key);

                    let html;
                    try {
                        html = await shopFetch(shop, url, opts.gapMs);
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
                    const refus = shop.verifierPage ? shop.verifierPage(html) : null;
                    if (refus) {
                        stats.rejected++;
                        noteReason(refus);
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
                            continue;
                        }
                        hint = fil.categorie;
                        sousType = fil.sousType;
                    }
                    const { offer: lue, reason } = pickOffer(shop, page.offers, url, hint);
                    const offer = lue && shop.titre ? { ...lue, name: shop.titre(lue.name, hint) } : lue;
                    const precisions = shop.precisions && page.product ? shop.precisions(html, hint) : '';
                    if (precisions) page.product = { ...page.product, description: `${precisions}. ${page.product.description || ''}` };
                    if (!offer) {
                        if (page.offers && page.offers.length) { stats.rejected++; noteReason(reason); }
                        else stats.noOffer++;
                        delete state.review[key]; // rupture ou vendeur tiers : relue au tour normal du sitemap
                        await gap();
                        continue;
                    }
                    const offerUrl = offer.url || url;
                    const cleanOffer = makeOffer(shop, { ...offer, url: offerUrl }, url, stampNow());
                    const jumeau = memeCode(ctx, hint, offer, url);
                    const lu = jumeau ? { item: null } : reconnaitre(hint, { ...offer, url: offerUrl }, page.product, sousType, data.components, shop);
                    const item = lu.item;
                    let invalid = jumeau ? null : lu.reason || validateItem(item, hint, offer);
                    const modele = invalid && !lu.final ? dejaAuCatalogue(data.components, hint, sousType, offer.name) : null;
                    if (modele) invalid = null;
                    if (invalid) {
                        if (lu.final) {
                            // Accessoire, ventilateur de boîtier, lot ou produit d'occasion : reconnu, pas de place au catalogue.
                            state.classified[key] = 'accessoire';
                            delete state.review[key];
                        } else {
                            // File de révision : la fiche est gardée avec la raison, et retentée quand le classifieur
                            // s'améliore (jamais rejetée pour de bon).
                            state.review[key] = { name: offer.name, shop: shop.merchant, url, hint, price: cleanOffer.price, reason: invalid, seenAt: stampNow(), ver: CLASSIFIER_VERSION, ...(cleanOffer.ean ? { ean: cleanOffer.ean } : {}) };
                            stats.unknown = (stats.unknown || 0) + 1;
                        }
                        stats.rejected++;
                        noteReason(invalid);
                        await gap();
                        continue;
                    }

                    // Si un nom de la file de révision est reconnu, on le retire de la file.
                    if (state.review[key]) delete state.review[key];
                    const existing = jumeau || modele || findEquivalent(ctx.nameIndex, data.components, item, offer.name, cleanOffer);
                    if (jumeau) stats.parCode = (stats.parCode || 0) + 1;
                    const doute = offreDouteuse(ctx, existing || item, cleanOffer, offer.name);
                    if (doute) {
                        stats.rejected++;
                        noteReason(doute);
                        await gap();
                        continue;
                    }
                    if (existing) {
                        const deja = (offers[existing.id] || []).find(o => o && o.merchant === shop.merchant);
                        state.classified[key] = hint;
                        stats.matched++;
                        // La boutique vend déjà cette pièce à une autre adresse : la moins chère en stock reste.
                        if (!deja || deja.stock === false || offerTotal(cleanOffer) < offerTotal(deja)) {
                            noter('offre', existing, cleanOffer, cleanOffer.updatedAt);
                            upsertOffer(offers, historyData, existing, cleanOffer, cleanOffer.updatedAt);
                            if (deja) stats.updatedOffers++; else stats.newOffers++;
                        }
                        knownUrls.add(key);
                        knownUrls.add(urlKey(cleanOffer.url));
                        await gap();
                        continue;
                    }

                    const totalPrice = round2(offerTotal(cleanOffer));
                    if (stats.newComponents >= opts.maxNew) {
                        noteReason('limite max-new atteinte');
                        await gap();
                        continue;
                    }
                    if (!growthValueOk(item, totalPrice, data, offers)) {
                        state.chers[key] = Date.now(); // relue dans une semaine : le prix peut baisser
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
                    const product = { ...item, id, bulk: true, price: totalPrice, priceUpdatedAt: stamp, priceSource: shop.merchant, ...(opts.marque ? { enLigne: true } : {}) };
                    const finalOffer = { ...cleanOffer, updatedAt: stamp };
                    noter('nouveau', product, finalOffer, stamp);
                    data.components.push(product);
                    ctx.nameIndex.set(`${product.category}|${normKey(product.name)}`, product);
                    offers[id] = [finalOffer];
                    historyData.products[id] = [{ date: stamp, price: totalPrice, merchant: shop.merchant }];
                    state.classified[key] = hint;
                    knownUrls.add(key);
                    knownUrls.add(urlKey(finalOffer.url));
                    stats.newComponents++;
                    newList.push({ id, name: product.name, price: totalPrice, url: url });
                    await gap();
                }
            }
        }

        const summary = [];
        if (opts.refresh) summary.push(`${stats.refreshOk} offre(s) relue(s) (${stats.refreshed} prix/stock changé(s), ${stats.refreshFailed} échec(s))`);
        if (!shop.refreshOnly) summary.push(`${stats.fetched} fiche(s) lue(s), ${stats.noOffer} sans offre, ${stats.rejected} rejetée(s), ${stats.matched} offre(s) rapprochée(s) (${stats.newOffers} nouvelle(s), ${stats.updatedOffers} mise(s) à jour, ${stats.parCode || 0} par code-barres), ${stats.newComponents} nouveau(x) composant(s)`);
        console.log(`${shop.merchant} : ${summary.join(' ; ')}${stats.stopped ? ` — ARRÊT : ${stats.stopped}` : ''}`);
        for (const [reason, count] of [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`   ignoré : ${reason} (${count})`);
        for (const add of newList.slice(0, 12)) console.log(`   + ${add.id} | ${add.name} | ${add.price.toFixed(2)} €`);
        if (newList.length > 12) console.log(`   ... et ${newList.length - 12} autre(s)`);
        if (stats.unknown) console.log(`   file de révision : ${stats.unknown} fiche(s) gardée(s) pour un prochain passage`);
        return stats;
    }

    // Les boutiques avancent en même temps ; chacune garde sa pause.
    const boutiques = {};
    await Promise.all(opts.shops.filter(key => SHOPS[key]).map(async key => {
        const shop = SHOPS[key];
        if (estArretee(shop)) { console.log(`${shop.merchant} : a refusé la lecture récemment, laissée tranquille.`); return; }
        try {
            boutiques[shop.merchant] = await runShop(shop);
        } catch (error) {
            console.log(`${shop.merchant} : ${error instanceof ShopStop ? 'ARRÊT' : 'erreur inattendue'} — ${error.message}`);
        }
        const st = state.shops[key];
        if (st && st.attente) st.attente = st.attente.filter(loc => {
            const k = urlKey(loc);
            return !knownUrls.has(k) && !Object.prototype.hasOwnProperty.call(state.classified, k) && !state.review[k] && !state.chers[k] && !ctx.lues.has(k);
        });
    }));

    const secondes = Math.round((Date.now() - ctx.startedAt) / 1000);
    const liste = Object.values(boutiques);
    const bilan = {
        composants: liste.reduce((n, b) => n + b.newComponents, 0),
        offres: liste.reduce((n, b) => n + b.newOffers + b.updatedOffers, 0),
        boutiques
    };
    if (opts.dryRun) {
        console.log(`Simulation (--dry-run) en ${secondes} s : aucune écriture. ${bilan.composants} composant(s) et ${bilan.offres} offre(s) auraient été ajoutés.`);
        return bilan;
    }
    await enregistrer(true);
    console.log(ctx.total ? `Écrit : ${ctx.total} composants au catalogue.` : 'Aucun changement retenu : données inchangées.');
    console.log(`Terminé en ${secondes} s : ${bilan.composants} nouveau(x) composant(s), ${bilan.offres} offre(s) ajoutée(s) ou mise(s) à jour.`);
    return bilan;
}

if (import.meta.main) {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) usage();
    else collecter(opts).then(r => { if (!r) process.exitCode = 1; }).catch(error => {
        console.error('Erreur collecte sitemaps : ' + error.message);
        process.exitCode = 1;
    });
}
