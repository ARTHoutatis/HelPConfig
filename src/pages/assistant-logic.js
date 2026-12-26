/**
 * Moteur de l'assistant de configs (sans page ni navigateur, testable avec bun).
 *
 * Idée générale, en simple :
 * 1. on garde les offres utilisables (neuf, en stock, vendeur accepté, prix pas trop vieux) ;
 * 2. pour chaque paire processeur + carte graphique, on part de la config complète la moins chère ;
 * 3. on améliore ensuite les pièces une par une, tant que l'amélioration vaut son prix ;
 * 4. on garde la config avec la meilleure note, dans le budget.
 *
 * Aucun prix ni aucune fiche n'est inventé : tout vient de components.json et offers.json.
 * La note sert seulement à comparer les configs entre elles. Ce n'est pas une mesure de FPS.
 */
import { offerSellerIsDirect, offerIsTrustedMarketplace, offerHasDirectBuyLink, offerAgeHours, optimizeBasketOffers, textIsNotNew } from './offer-logic.js';
import { ssdLevel, psuCertification, psuCertificationText } from './pieces-verifiees.js';
import { puissanceCpu } from './puissance-cpu.js';
import { choisirAlim } from './alimentation.js';
import { gpuTooLong, coolerTooHigh, radiatorTooLarge, caseFormFactorMismatch } from './compat-logic.js';

export const CATEGORY_LABELS = {
    cpu: 'Processeur (CPU)',
    gpu: 'Carte graphique (GPU)',
    motherboard: 'Carte mère',
    ram: 'Mémoire RAM',
    storage: 'Stockage (SSD)',
    psu: 'Alimentation (PSU)',
    case: 'Boîtier',
    cooling: 'Refroidissement'
};
export const CATEGORY_ORDER = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling'];

const num = value => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const round2 = value => Math.round(value * 100) / 100;
const nameOf = product => String((product && product.name) || '');

export function dimValue(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/* ============================================
   ALIMENTATION
   Méthode de la fiche « Consommation d'un PC de jeu et choix de l'alimentation ».
   CPU en jeu / au pic : valeurs de chaque modèle, dans puissance-cpu.js.
   GPU : TDP constructeur. Reste du PC : 60 W. Tout est compté sur le rail 12 V (prudent).
   Minimum, puissance conseillée et usage intensif : règle commune du site, dans alimentation.js.
   ============================================ */
const PSU_REST_WATTS = 60;
const PSU_EFFICIENCY = 0.93;
export const PSU_EFFICIENCY_RANK = { '80 PLUS White': 1, '80+ White': 1, White: 1, Bronze: 2, Silver: 2, Gold: 3, Platinum: 4, Titanium: 5 };

export const cpuPowerProfile = puissanceCpu;

export function psuEstimate(cpu, gpu) {
    const profile = cpuPowerProfile(cpu);
    const gpuWatts = num(gpu.tdp);
    const gameWatts = profile.game + gpuWatts + PSU_REST_WATTS;
    const peakWatts = profile.peak + gpuWatts + PSU_REST_WATTS;
    const alim = choisirAlim(gpuChip(gpu), peakWatts);
    return {
        cpuGameWatts: profile.game,
        cpuPeakWatts: profile.peak,
        gpuWatts,
        restWatts: PSU_REST_WATTS,
        gameWatts,
        peakWatts,
        gameAmps: Math.round((gameWatts / 12) * 10) / 10,
        peakAmps: Math.round((peakWatts / 12) * 10) / 10,
        wallGameWatts: Math.round(gameWatts / PSU_EFFICIENCY),
        wallPeakWatts: Math.round(peakWatts / PSU_EFFICIENCY),
        brandWatts: alim.marque,
        minimumWatts: alim.minimum,
        adviseWatts: alim.conseillee,
        intensiveWatts: alim.intensive
    };
}

/* ============================================
   PROCESSEURS : cœurs et sortie vidéo
   Nombre de cœurs publié par AMD et Intel. Un modèle absent de la liste reste utilisable,
   mais son nombre de cœurs n'est pas affiché.
   [motif, cœurs rapides, cœurs économes, force d'un cœur rapide, force d'un cœur économe]
   ============================================ */
const CPU_CORES = [
    [/ryzen 3 4100\b/i, 4, 0, 1.6, 0],
    [/ryzen 5 4500\b/i, 6, 0, 1.6, 0],
    [/ryzen 5 (?:5500|5500f|5500gt|5600|5600x|5600gt)\b/i, 6, 0, 1.8, 0],
    [/ryzen 7 (?:5700|5700x|5800x|5800x3d)\b/i, 8, 0, 1.8, 0],
    [/ryzen 9 5900x\b/i, 12, 0, 1.8, 0],
    [/ryzen 9 (?:5900xt|5950x)\b/i, 16, 0, 1.8, 0],
    [/ryzen 5 (?:7500|7500f|7500x3d|7600|7600x|7600x3d|8400f)\b/i, 6, 0, 2.3, 0],
    [/ryzen 7 (?:7700|7700x|7700x3d|7800x3d|8700f)\b/i, 8, 0, 2.3, 0],
    [/ryzen 9 (?:7900|7900x|7900x3d)\b/i, 12, 0, 2.4, 0],
    [/ryzen 9 (?:7950x|7950x3d)\b/i, 16, 0, 2.4, 0],
    [/ryzen 5 (?:9600|9600x)\b/i, 6, 0, 2.7, 0],
    [/ryzen 7 (?:9700x|9800x3d|9850x3d)\b/i, 8, 0, 2.7, 0],
    [/ryzen 9 (?:9900x|9900x3d)\b/i, 12, 0, 2.7, 0],
    [/ryzen 9 (?:9950x|9950x3d|9950x3d2)\b/i, 16, 0, 2.6, 0],
    [/i3-1[23]100f?\b/i, 4, 0, 2.1, 0],
    [/i5-12[45]00f?\b/i, 6, 0, 2.0, 0],
    [/i5-12600kf?\b/i, 6, 4, 2.2, 1.0],
    [/i5-1[34]400f?\b/i, 6, 4, 2.0, 0.95],
    [/i5-1[34]500\b/i, 6, 8, 2.1, 1.0],
    [/i5-1[34]600kf?\b/i, 6, 8, 2.4, 1.15],
    [/i7-12700k?f?\b/i, 8, 4, 2.3, 1.05],
    [/i9-12900kf?\b/i, 8, 8, 2.3, 1.05],
    [/i7-13700kf?\b/i, 8, 8, 2.5, 1.2],
    [/i7-14700k?f?\b/i, 8, 12, 2.5, 1.2],
    [/i9-1[34]900kf?\b/i, 8, 16, 2.6, 1.2],
    [/ultra 5 225f?\b/i, 6, 4, 2.2, 1.4],
    [/ultra 5 235\b/i, 6, 8, 2.2, 1.4],
    [/ultra 5 245kf?\b/i, 6, 8, 2.3, 1.45],
    [/ultra 5 250kf? plus\b/i, 6, 12, 2.3, 1.45],
    [/ultra 7 265kf?\b/i, 8, 12, 2.3, 1.45],
    [/ultra 7 270k plus\b/i, 8, 16, 2.3, 1.45],
    [/ultra 9 285k?\b/i, 8, 16, 2.3, 1.45]
];

function cpuCoreRow(cpu) {
    const name = nameOf(cpu);
    return CPU_CORES.find(([re]) => re.test(name)) || null;
}

export function cpuCores(cpu) {
    const row = cpuCoreRow(cpu);
    return row ? row[1] + row[2] : null;
}

// Force du processeur quand un logiciel utilise tous les cœurs (montage, 3D). Échelle de 0 à 100.
function cpuMultiScore(cpu) {
    const row = cpuCoreRow(cpu);
    if (!row) return Math.max(10, num(cpu.perfScore) * 0.45);
    return Math.min(100, (row[1] * row[3] + row[2] * row[4]) / 0.43);
}

// Le processeur sait-il afficher une image sans carte graphique ?
// Intel : oui, sauf les modèles « F ». AMD : Ryzen 7000 et 9000 (sauf « F ») et modèles « G ».
export function cpuHasGraphics(cpu) {
    const name = nameOf(cpu);
    if (/\b(?:i[3579]-\d{4,5}|ultra \d \d{3})/i.test(name)) return !/\b(?:i[3579]-\d{4,5}|ultra \d \d{3})k?f\b/i.test(name);
    const amd = name.match(/ryzen \d (\d{4})([a-z0-9]*)/i);
    if (!amd) return false;
    if (/f$/i.test(amd[2])) return false;
    if (/^g/i.test(amd[2])) return true;
    return /^[79]/.test(amd[1]);
}

/* ============================================
   CHOIX DU PROPRIÉTAIRE DU SITE
   ============================================ */
export const BUDGET_SHIPPING_FALLBACK = 8.9;
// Prix « vérifié » : relevé depuis moins de 24 h. Au-delà, le prix est montré comme « à revérifier ».
export const BUDGET_FRESH_H = 24;
// Âge maximum accepté, en heures : 7 jours, puis 14 et 30 jours seulement si le catalogue est trop vide.
const AGE_STEPS_H = [168, 336, 720];
const MIN_CHOICES_PER_CATEGORY = 4;
export const BUDGET_LOW_END_STORAGE_RE = /kingston\s+nv[123]\b|crucial\s+p3\b|crucial\s+bx\d|wd\s+green\b|acer\s+fa100\b|silicon\s+power\s+a60\b|sandisk\s+plus\b/i;
const FAVORITE_STORAGE_IDS = new Set(['ssd-fanxiang-s880-1-to', 'ssd-fanxiang-s101-1-to']);
const LOW_TRUST_BRAND_RE = /\b(mars gaming|nox|tempest|forgeon|krom|ozone|vinga|talius|nfortec|tooq|unykach|l link|keep out|approx|regnum|slink|hiditec|tacens|aerocool luxpro\w*)\b/i;
const FAVORITE_PSU_RE = /\b(adata|xpg)\b/i;
const INTEL_GPU_RE = /\b(?:intel\s+)?arc\s+[ab]\d{3}\b/i;
const MIN_CPU_PERF = 55;
const MIN_GPU_PERF = 24;
const MIN_GAMING_GPU_PERF = 26;
export const BUDGET_USED_GPU_MODELS = 'RTX 3060 Ti, RTX 3070, RTX 4060, RX 7600, RX 6700 XT';

export const WIFI_BOARD_RE = /wi-?fi|\bax\b/i;
export const SILENT_CASE_RE = /be quiet|pure base|fractal design north|define 7/i;
const CASE_STYLE_RE = {
    white: /\b(?:blanc|blanche|white|snow)\b/i,
    black: /\b(?:noir|noire|black)\b/i,
    rgb: /\ba?rgb\b/i,
    // Boîtiers « aquarium » connus pour leurs grandes vitres.
    glass: /\b(?:glass|verre|tg|pano|o11|h9|h6|vision|sky two|king 45)\b/i
};

// Seulement du neuf : la règle commune est dans offer-logic.js, on ajoute ici les noms de vendeurs d'occasion.
const USED_SELLER_RE = /ocasi[oó]n|occasion|renewed|open[ -]?box|warehouse|seconde main/i;

/* ============================================
   OFFRES
   ============================================ */

// Délais de livraison indicatifs (jours ouvrés) par boutique.
const MERCHANT_DELIVERY = [
    [/amazon\.(?:de|es|it)/i, 2, 5],
    [/pccomponentes/i, 3, 5],
    [/amazon/i, 1, 3],
    [/ldlc|materiel\.net|cybertek|topachat/i, 2, 3],
    [/rue du commerce|grosbill|infomax|1fodiscount/i, 2, 4],
    [/compumsa/i, 3, 5],
    [/alternate|reichelt/i, 3, 5],
    [/caseking/i, 4, 6],
    [/aliexpress/i, 10, 15]
];

export function merchantDelivery(merchant) {
    const hit = MERCHANT_DELIVERY.find(([re]) => re.test(String(merchant || '')));
    return hit ? { min: hit[1], max: hit[2] } : { min: 3, max: 6 };
}

// Vendeur direct = la boutique elle-même.
// AliExpress est une place de marché, et une offre Amazon sans nom de vendeur n'est pas vérifiable :
// ces deux cas comptent comme « vendeur tiers ».
export function budgetOfferIsDirect(offer) {
    if (!offer || !offerSellerIsDirect(offer)) return false;
    const merchant = String(offer.merchant || '');
    if (/aliexpress/i.test(merchant)) return false;
    if (/^amazon/i.test(merchant) && !String(offer.seller || '').trim()) return false;
    return true;
}

// Une offre est utilisable si elle est neuve, en stock, avec un lien d'achat, un vendeur accepté et une date connue.
export function budgetOfferEligible(offer, nowMs, opts) {
    const options = opts || {};
    if (!offer || offer.stock !== true || !(num(offer.price) > 0)) return false;
    if (!offerHasDirectBuyLink(offer)) return false;
    const t = offer.updatedAt ? new Date(offer.updatedAt).getTime() : NaN;
    if (!Number.isFinite(t) || t > nowMs + 5 * 60 * 1000) return false;
    if ((nowMs - t) > (options.maxAgeH || AGE_STEPS_H[0]) * 36e5) return false;
    if (USED_SELLER_RE.test(String(offer.seller || '')) || textIsNotNew(offer.seller)) return false;
    if (budgetOfferIsDirect(offer)) return true;
    if (!options.allowMarketplace) return false;
    return offerIsTrustedMarketplace(offer) || /^(?:aliexpress|amazon)/i.test(String(offer.merchant || ''));
}

function offerDelivery(offer) {
    const base = merchantDelivery(offer.merchant);
    return budgetOfferIsDirect(offer) || /aliexpress/i.test(offer.merchant) ? base : { min: base.min + 1, max: base.max + 2 };
}

// Coût d'une offre. « rank » sert au classement : il ajoute de petits malus (attente, vendeur tiers, prix ancien)
// qui ne sont jamais ajoutés au prix affiché.
export function budgetOfferCost(offer, nowMs = Date.now()) {
    const known = offer.shipping != null && !offer.shippingEstimated;
    const ship = known ? num(offer.shipping) : BUDGET_SHIPPING_FALLBACK;
    const delivery = offerDelivery(offer);
    const trust = budgetOfferIsDirect(offer) ? 0 : 3 + offer.price * 0.02;
    const oldDays = Math.max(0, offerAgeHours(offer, nowMs) - BUDGET_FRESH_H) / 24;
    const rank = round2(offer.price + ship + trust + delivery.max * 0.15 + offer.price * Math.min(0.04, oldDays * 0.005));
    return { ship, shipEstimated: !known, delivery, total: round2(offer.price + ship), rank };
}

// Prix très en dessous des autres boutiques : souvent une erreur de relevé. On l'ignore.
function dropSuspectPrices(offers, allOffers) {
    const prices = allOffers.filter(o => o && o.stock && num(o.price) > 0).map(o => num(o.price)).sort((a, b) => a - b);
    if (prices.length < 3) return offers;
    const median = prices[Math.floor(prices.length / 2)];
    return offers.filter(o => num(o.price) >= median * 0.5);
}

const STALE_GAP = 0.1;

// Offres utilisables d'un produit, la mieux classée d'abord.
export function budgetUsableOffers(allOffers, nowMs, opts) {
    const list = allOffers.filter(o => budgetOfferEligible(o, nowMs, opts) && (!opts || !opts.merchant || o.merchant === opts.merchant));
    const rows = dropSuspectPrices(list, allOffers)
        .map(o => ({ o, cost: budgetOfferCost(o, nowMs), fresh: offerAgeHours(o, nowMs) <= BUDGET_FRESH_H }))
        .sort((a, b) => a.cost.rank - b.cost.rank);
    // Face à une offre lue depuis moins de 24 h, une offre plus ancienne doit être nettement moins chère.
    if (!rows.some(r => r.fresh)) return rows;
    const note = r => r.cost.rank + (r.fresh ? 0 : r.o.price * STALE_GAP);
    return rows.sort((a, b) => note(a) - note(b));
}

// Frais de port d'une commande : un seul envoi par boutique (port publié, sinon estimé).
export function budgetShippingFor(entries) {
    const byMerchant = new Map();
    for (const e of entries) {
        if (!e || !e.offer) continue;
        const known = e.offer.shipping != null && !e.offer.shippingEstimated ? num(e.offer.shipping) : null;
        const cur = byMerchant.get(e.offer.merchant);
        if (cur === undefined) byMerchant.set(e.offer.merchant, known);
        else if (known != null) byMerchant.set(e.offer.merchant, cur == null ? known : Math.max(cur, known));
    }
    let total = 0;
    const detail = new Map();
    byMerchant.forEach((known, merchant) => {
        const ship = known == null ? BUDGET_SHIPPING_FALLBACK : known;
        total += ship;
        detail.set(merchant, { ship, estimated: known == null });
    });
    return { total: round2(total), detail };
}

function partsTotal(parts) {
    let items = 0;
    const shops = [];
    const ports = [];
    for (const category of CATEGORY_ORDER) {
        const e = parts[category];
        if (!e) continue;
        items += e.price;
        const i = shops.indexOf(e.offer.merchant);
        const known = e.shipEstimated ? -1 : e.ship;
        if (i < 0) { shops.push(e.offer.merchant); ports.push(known); }
        else if (known > ports[i]) ports[i] = known;
    }
    for (const port of ports) items += port < 0 ? BUDGET_SHIPPING_FALLBACK : port;
    return round2(items);
}

/* ============================================
   BESOINS DE LA PERSONNE
   ============================================ */
export const BUDGET_USAGES = { gaming: 'Jeux', streaming: 'Jeux + stream', creation: 'Création / montage', office: 'Bureautique', mixed: 'Jeux + travail' };
// Types de jeux de la question « Tu joues à quoi ? ».
export const BUDGET_GAMES = { fps: 'Compétitifs', recents: 'Gros jeux récents', gestion: 'Gestion, simulation', legers: 'Jeux légers' };
export const BUDGET_RES_LABELS = { '1080p': '1080p', '1440p': '1440p', '4k': '4K' };
export const BUDGET_AESTHETIC_LABELS = {
    compact: 'Boîtier compact', silent: 'Silencieux', white: 'Boîtier blanc', black: 'Boîtier noir', rgb: 'Lumières RGB', glass: 'Grande vitre'
};

// Tailles de SSD proposées, en Go. Une taille du commerce varie un peu : 480, 500 et 512 Go vont ensemble.
export const STORAGE_SIZES = [512, 1000, 2000, 4000];

export function storageSizeOf(go) {
    return STORAGE_SIZES.find(size => go >= size * 0.88 && go <= size * 1.1) || 0;
}

export function computeBudgetMeta(prefs) {
    const usage = BUDGET_USAGES[prefs.usage] ? prefs.usage : 'gaming';
    const games = prefs.games || [];
    const software = prefs.software || [];
    const aesthetic = prefs.aesthetic || [];
    // « Je ne sais pas » : l'écran suit le budget de départ.
    const parBudget = num(prefs.budget) >= 1300 ? '1440p' : '1080p';
    const resolution = prefs.resolution === 'unknown' || !BUDGET_RES_LABELS[prefs.resolution] ? parBudget : prefs.resolution;
    const heavySoftware = software.some(s => s === 'video' || s === '3d' || s === 'dev');
    const gamingProfile = usage === 'gaming' || usage === 'streaming' || usage === 'mixed';
    const heavyRig = usage === 'creation' || heavySoftware || software.includes('photo');
    // Jusqu'où un processeur suit la carte graphique. En 4K, la carte graphique travaille plus, donc il suit plus loin.
    let cpuReach = { '1080p': 0.7, '1440p': 0.95, '4k': 1.35 }[resolution];
    // Jeux compétitifs, gestion et simulation : le processeur compte plus.
    if (games.includes('fps')) cpuReach *= 0.65;
    else if (games.includes('gestion')) cpuReach *= 0.72;
    // Part des logiciels qui utilisent tous les cœurs (0 = que du jeu, 1 = que du travail).
    let workShare = { gaming: 0, streaming: 0.15, mixed: 0.22, creation: 0.62, office: 0 }[usage];
    if (gamingProfile && heavySoftware) workShare += 0.1;
    if (gamingProfile && software.includes('stream') && usage !== 'streaming') workShare += 0.1;
    if (usage === 'creation') {
        if (software.includes('3d')) workShare = 0.5;
        if (software.includes('dev') && !software.includes('3d') && !software.includes('video')) workShare = 0.8;
    }
    // Bureautique : pas besoin de carte graphique, la puce vidéo du processeur suffit.
    const officeOnly = usage === 'office' && !games.length && !software.some(s => s === 'video' || s === '3d');
    let discordUsage = 'gaming-1440';
    if (usage === 'creation') discordUsage = 'creation';
    else if (usage === 'office') discordUsage = 'office';
    else if (resolution === '1080p') discordUsage = 'gaming-1080';
    else if (resolution === '4k') discordUsage = 'gaming-4k';
    const label = BUDGET_USAGES[usage] + (gamingProfile && prefs.resolution !== 'unknown' ? ' ' + BUDGET_RES_LABELS[resolution] : '');
    return {
        usage, resolution, label, discordUsage, gamingProfile, heavyRig, heavySoftware, cpuReach, workShare, officeOnly,
        noGpu: !!prefs.noGpu,
        integrated: officeOnly && !prefs.noGpu,
        pcBudget: num(prefs.pcBudget),
        storageGo: STORAGE_SIZES.includes(num(prefs.storageGo)) ? num(prefs.storageGo) : 0,
        wifi: prefs.network === 'wifi',
        compact: aesthetic.includes('compact'),
        silent: aesthetic.includes('silent'),
        styles: ['white', 'black', 'rgb', 'glass'].filter(key => aesthetic.includes(key)),
        // Une dépense de 10 % du budget doit apporter au moins 1,2 % de mieux (5 % en bureautique).
        jeux: gamingProfile ? games : [],
        thrift: officeOnly ? 0.5 : 0.12
    };
}

/* ============================================
   NOTE DES PIÈCES
   Les valeurs sont des pourcentages : 0.05 = la config vaut environ 5 % de plus pour cet usage.
   ============================================ */

// Nouvelle génération : NVIDIA RTX 50 et AMD RX 9000. Les autres passent après.
export function gpuIsRecent(gpu) {
    return /\brtx\s*50\d{2}\b|\brx\s*9\d{3}\b/i.test(nameOf(gpu));
}

// Une ancienne carte un peu plus rapide ne passe pas devant une nouvelle (ex. RX 7600 et RTX 5050).
function gpuYearScore(gpu) {
    if (gpuIsRecent(gpu)) return 0.03;
    return /\brtx\s*40\d{2}\b|\brx\s*7\d{3}\b/i.test(nameOf(gpu)) ? -0.09 : -0.12;
}

function gpuExtras(gpu, meta) {
    const vram = num(gpu.vramGo);
    let value = gpuYearScore(gpu);
    // 8 Go suffisent en 1080p (demande d'ARTH, 26/12) : aucun malus. Le malus commence en 1440p.
    const hd = meta.resolution === '1080p';
    const small = { '1080p': 0, '1440p': 0.045, '4k': 0.1 }[meta.resolution];
    if (vram < 8) value -= hd ? 0.03 : small * 2;
    else if (vram < 12) value -= small;
    else if (vram >= 16) value += hd ? 0.005 : 0.02;
    if (meta.usage === 'creation' && vram >= 16) value += 0.02;
    // Les gros jeux récents remplissent plus la mémoire vidéo : un peu plus de marge, surtout au-dessus du 1080p.
    if (meta.jeux.includes('recents')) value += vram >= 16 ? (hd ? 0.015 : 0.05) : vram >= 12 ? (hd ? 0.01 : 0.02) : (hd ? 0 : -0.03);
    return value;
}

function cpuExtras(cpu, meta) {
    let value = /ryzen/i.test(nameOf(cpu)) ? 0.02 : 0;
    // Le Ryzen 7 5800X chauffe plus que le 5700X pour peu de gain.
    if (/\b5800x\b/i.test(nameOf(cpu))) value -= 0.02;
    // Le 5600X va à peine plus vite que le 5600.
    if (/\b5600x\b/i.test(nameOf(cpu))) value -= 0.02;
    // AM5 : la carte mère pourra recevoir un processeur plus récent plus tard.
    if (cpu.socket === 'AM5') value += meta.pcBudget >= 1500 ? 0.05 : 0.02;
    // AM4 : plus aucun nouveau processeur ne sortira dessus. Pas pour un beau budget.
    if (cpu.socket === 'AM4' && meta.pcBudget >= 1500) value -= 0.05;
    // Gros budget : 8 cœurs plutôt que 6 quand l'écart de prix est petit.
    if (meta.gamingProfile && meta.pcBudget >= 2000 && cpuCores(cpu) >= 8) value += 0.01;
    // X3D : sa grosse mémoire interne donne des images par seconde plus régulières en jeu.
    if (meta.gamingProfile && /x3d/i.test(nameOf(cpu))) value += meta.pcBudget >= 1500 ? 0.04 : 0.01;
    if (/x3d/i.test(nameOf(cpu)) && (meta.jeux.includes('fps') || meta.jeux.includes('gestion'))) value += 0.06;
    return value;
}

/* Processeur minimum (note du site) pour chaque niveau de carte graphique en jeu.
   But : pas de petit processeur avec une grosse carte (ex. Ryzen 5 5600X avec une RX 9070 GRE).
   En 4K, la carte graphique travaille plus et le processeur un peu moins. */
export function cpuNeededFor(gpu, meta) {
    const perf = num(gpu && gpu.perfScore);
    const ease = meta.resolution === '4k' ? 4 : 0;
    if (perf >= 70) return 92 - ease;
    if (perf >= 55) return 84 - ease;
    if (perf >= 43) return 78 - ease;
    if (perf >= 35) return 67;
    return 60;
}

// Puissance estimée de la paire processeur + carte graphique pour l'usage demandé.
function pairPower(cpu, gpu, meta) {
    const cpuPerf = num(cpu.perfScore);
    if (meta.officeOnly) return Math.pow(Math.min(cpuPerf, 76), 0.6);
    const multi = cpuMultiScore(cpu);
    if (!gpu) {
        const game = Math.min(cpuPerf, 95);
        return meta.gamingProfile ? Math.pow(game, 1 - meta.workShare) * Math.pow(multi, meta.workShare) : Math.pow(multi, 0.7) * Math.pow(game, 0.3);
    }
    const gpuPerf = num(gpu.perfScore);
    if (meta.gamingProfile) {
        // La pièce la plus lente limite les images par seconde.
        const game = Math.pow(Math.pow(gpuPerf, -3) + Math.pow(cpuPerf * meta.cpuReach, -3), -1 / 3);
        return Math.pow(game, 1 - meta.workShare) * Math.pow(multi, meta.workShare);
    }
    return Math.pow(multi, meta.workShare) * Math.pow(gpuPerf, 1 - meta.workShare);
}

/* ============================================
   CE QUE DIT LE LIEN DE LA BOUTIQUE
   Le catalogue se trompe parfois sur le nombre de barrettes ou la couleur.
   On croit seulement ce qui est écrit dans l'adresse de la fiche.
   ============================================ */

function linkText(offer) {
    const url = String((offer && offer.url) || '');
    try { return decodeURIComponent(url); } catch (e) { return url; }
}

// Même numéro d'article = même produit (boutiques Alternate, ou fiche Amazon).
function articleKey(offer) {
    const url = String((offer && offer.url) || '');
    const alternate = url.match(/alternate\.[a-z]+\/.*\/product\/(\d+)/i);
    if (alternate) return 'alternate:' + alternate[1];
    const amazon = url.match(/amazon\.[a-z.]+\/(?:.*\/)?dp\/([A-Z0-9]{10})/i);
    return amazon ? 'amazon:' + amazon[1] : '';
}

/** Nombre de barrettes écrit dans le lien de la boutique, ou 0 si ce n'est pas écrit. */
export function ramSticks(offer) {
    const text = linkText(offer);
    const m = text.match(/(?:^|[^\da-z])([1248])[\s-]*(?:x|×)[\s-]*(\d{1,2})(?!\d)/i);
    if (m) return Number(m[1]);
    if (/dual-?kit|kit-(?:de-)?(?:2-)?barr?ettes/i.test(text)) return 2;
    if (/single-?kit|\/p\d+-barr?ette-memoire/i.test(text)) return 1;
    return 0;
}

const WHITE_RE = /\b(?:blanc|blanche|white|snow|wei(?:ss|ß)|blanc[oa]|bianc[oa])\b/i;
const BLACK_RE = /\b(?:noir|noire|black|schwarz|negr[oa]|nero)\b/i;

// « white », « black », ou '' quand la couleur n'est pas écrite (ou que les deux le sont).
function colorOfText(text) {
    const white = WHITE_RE.test(text);
    const black = BLACK_RE.test(text);
    return white === black ? '' : (white ? 'white' : 'black');
}

// Range par numéro d'article ce qui est écrit au moins une fois quelque part.
function buildArticleFacts(products, offersFor) {
    const facts = new Map();
    const learn = (key, field, value) => {
        if (!key || !value) return;
        const fact = facts.get(key) || {};
        // Deux réponses différentes : on ne sait plus.
        fact[field] = fact[field] === undefined || fact[field] === value ? value : null;
        facts.set(key, fact);
    };
    products.forEach(p => {
        if (p.category !== 'ram' && p.category !== 'case') return;
        offersFor(p.id).forEach(o => {
            if (p.category === 'ram') learn(articleKey(o), 'sticks', ramSticks(o));
            else learn(articleKey(o), 'color', colorOfText(nameOf(p)) || colorOfText(linkText(o)));
        });
    });
    return facts;
}

// Pièce blanche alors que la personne n'a pas demandé de blanc : elle ne va pas avec le reste.
function colorMalus(product, meta) {
    return !meta.styles.includes('white') && /\b(?:blanc|blanche|white|snow|ice|silver)\b/i.test(nameOf(product)) ? -0.02 : 0;
}

function ramValue(ram, meta, cpu, sticks) {
    const go = num(ram.capacityGo);
    const speed = num(ram.speed);
    let value;
    if (meta.officeOnly) value = go < 16 ? -0.15 : (go < 32 ? 0 : 0.03);
    else if (meta.heavyRig) value = go < 16 ? -0.4 : (go < 32 ? -0.12 : (go < 48 ? 0 : (go < 64 ? 0.02 : (go < 96 ? 0.04 : 0.045))));
    else value = go < 16 ? -0.25 : (go < 32 ? 0 : (meta.pcBudget >= 1700 ? 0.11 : 0.075));
    if (go === 24) value += 0.02;
    // Une seule barrette (DDR5 seulement) : moins rapide. Les processeurs X3D y perdent moins.
    if (sticks === 1) value -= /x3d/i.test(nameOf(cpu)) ? 0.06 : 0.14;
    if (ram.type === 'DDR4') value += speed >= 3200 ? 0 : -0.04;
    else value += speed >= 6000 ? 0.008 : (speed >= 5600 ? 0.004 : (speed < 5200 ? -0.015 : 0));
    return value;
}

// SSD : une bonne mémoire TLC d'abord. La puce de cache (DRAM) est un plus : elle ne vaut un gros supplément que sur un gros budget.
const SSD_LEVEL_VALUE = { top: 0.045, tlc: 0.04, qlc: -0.03 };
const SSD_TOP_BIG_BUDGET = 0.07;

function storageValue(ssd, meta) {
    const go = num(ssd.capacityGo);
    const gaming = !meta.officeOnly && meta.pcBudget >= 1100;
    let value = ssd.interface === 'NVMe' ? 0 : (gaming ? -0.06 : -0.03);
    const bigBudget = meta.pcBudget >= 2300;
    if (go < 900) value -= meta.officeOnly ? 0.03 : (meta.pcBudget >= 1000 ? 0.12 : 0.06);
    else if (go >= 3500) value += meta.heavyRig ? 0.06 : 0.035;
    else if (go >= 1800) value += meta.heavyRig ? 0.045 : (bigBudget ? 0.06 : 0.02);
    const level = ssdLevel(ssd);
    // Mémoire inconnue : mieux vaut un modèle vérifié dès que le budget est correct.
    if (!level && gaming) value -= 0.05;
    value += (level === 'top' && bigBudget ? SSD_TOP_BIG_BUDGET : (SSD_LEVEL_VALUE[level] || 0)) * (meta.officeOnly ? 0.6 : 1);
    if (FAVORITE_STORAGE_IDS.has(ssd.id)) value += 0.008;
    return value;
}

/* Niveau d'une carte mère, d'après sa puce et sa gamme.
   0 = entrée de gamme : A520, A620, H610, H810, et B840 (AMD la présente comme l'entrée de gamme : PCIe 3.0, pas de réglage du processeur).
   1 = modèle simple, ou gamme non reconnue dans le nom.  2 = modèle solide.  3 = haut de gamme (puces X et Z).
   Le nom ne dit pas tout : une carte mesurée par un testeur passe avant la règle. */
const BOARD_MEASURED = [
    // Test de 2024 avec un Ryzen 9 7950X : https://www.techspot.com/news/102619-new-affordable-amd-b650-motherboard-roundup.html
    [/asrock b650m[\s-]*hdv/i, 2],
    [/gigabyte b650m[\s-]*ds3h/i, 2],
    // Même article et https://www.techspot.com/review/2633-amd-b650-motherboards/ : plus de 100 °C, ou puissance bridée (version II)
    [/prime b650m[\s-]*a\b/i, 1],
    [/prime b650[\s-]*plus/i, 1]
];
const BOARD_SOLID_RE = /\b(?:tuf|rog|strix|proart|mag|mpg|meg|tomahawk|mortar|aorus|gaming x|eagle|steel legend|live ?mixer|taichi|nova|riptide|pro ?rs|pro race sport|pro ?4|project zero)\b/i;

export function boardLevel(mb) {
    const name = nameOf(mb);
    const m = name.match(/\b([ABHXZ])(\d{3})([A-Z]{0,2})\b/i);
    if (!m) return 1;
    const letter = m[1].toUpperCase();
    if (letter === 'X' || letter === 'Z') return 3;
    if (m[2] === '840' || (letter !== 'B' && m[2] !== '670' && m[2] !== '770')) return 0;
    const measured = BOARD_MEASURED.find(([re]) => re.test(name));
    if (measured) return measured[1];
    if (BOARD_SOLID_RE.test(name)) return 2;
    const suffix = (name.slice(m.index + m[0].length).match(/^[\s-]*([a-z]+)\b/i) || [])[1] || '';
    if (/^asus prime/i.test(name)) return /^(?:a|plus)$/i.test(suffix) ? 2 : 1;
    if (/^msi/i.test(name)) return /^(?:a|s|vc)$/i.test(suffix) || (/^p$/i.test(suffix) && !/m/i.test(m[3])) || /gaming plus/i.test(name) ? 2 : 1;
    return 1;
}

// Un processeur qui consomme beaucoup a besoin d'une carte mère solide, sinon elle chauffe et le ralentit.
function boardLevelNeeded(cpu) {
    const watts = num(cpu.tdp);
    return watts >= 120 && !/x3d/i.test(nameOf(cpu)) ? 2 : (watts >= 105 ? 1 : 0);
}

const BOARD_LEVEL_VALUE = [0, 0.018, 0.06, 0.066];

function boardValue(mb, meta, cpu) {
    const level = boardLevel(mb);
    // En bureautique, une carte mère simple suffit.
    let value = meta.officeOnly ? Math.min(0.024, BOARD_LEVEL_VALUE[level]) : BOARD_LEVEL_VALUE[level];
    // Une carte mère d'entrée de gamme n'est pas faite pour un gros processeur ni un gros budget.
    const hungry = num(cpu.tdp) >= 105 || cpuPowerProfile(cpu).peak >= 180;
    if (hungry && level < 2) value -= level === 0 ? 0.07 : 0.03;
    if (meta.pcBudget >= 1500 && !meta.officeOnly && level < 2) value -= level === 0 ? 0.03 : 0.015;
    // Dès 1 100 €, une carte mère d'entrée de gamme ne doit plus payer un autre confort (32 Go de RAM, par exemple).
    if (meta.pcBudget >= 1100 && !meta.officeOnly && level === 0) value -= 0.06;
    if (WIFI_BOARD_RE.test(nameOf(mb))) value += meta.wifi ? 0.08 : 0.004;
    if (meta.compact && mb.formFactor !== 'ATX') value += 0.01;
    return value;
}

function psuValue(psu, meta, est) {
    const rank = PSU_EFFICIENCY_RANK[psu.efficiency] || 1;
    const watts = num(psu.wattage);
    let value = [0, -0.02, 0, 0.016, 0.02, 0.021][rank];
    if (rank < 3 && meta.pcBudget >= 900 && !meta.officeOnly) value -= 0.02;
    // Montage vidéo, 3D, streaming : une taille de plus que le conseil habituel.
    const comfort = meta.usage === 'creation' || meta.workShare >= 0.3 ? num(est.intensiveWatts) : num(est.adviseWatts);
    if (watts < comfort) value -= 0.02;
    // Trop puissante pour la config : de l'argent perdu.
    else if (watts > comfort + 150) value -= 0.02;
    // Certification confirmée par la marque : elle passe devant une simple annonce de boutique.
    const cert = psuCertification(psu);
    if (cert) value += cert.plus && cert.cyb ? 0.05 : 0.042;
    if (FAVORITE_PSU_RE.test(nameOf(psu))) value += 0.006;
    return value;
}

function coolingNeed(cpu) {
    return Math.ceil(Math.max(num(cpu.tdp), cpuPowerProfile(cpu).peak) * 1.1);
}

function coolingValue(cooler, meta, cpu) {
    const ratio = num(cooler.tdpRating) / coolingNeed(cpu);
    let value = ratio >= 1.3 ? 0.012 : (ratio >= 1.12 ? 0.008 : 0);
    if (meta.silent && ratio >= 1.3) value += 0.01;
    if (cooler.coolerType === 'aio') value -= 0.003;
    return value;
}

function caseIsCompact(pcCase) {
    return Array.isArray(pcCase.formFactors) && !pcCase.formFactors.includes('ATX');
}

function caseValue(pcCase, meta, color) {
    const name = nameOf(pcCase);
    let value = /airflow|flow|mesh|\bair\b/i.test(name) ? 0.006 : 0;
    if (meta.compact) value += caseIsCompact(pcCase) ? 0.1 : 0;
    if (meta.silent) value += SILENT_CASE_RE.test(name) ? 0.05 : 0;
    meta.styles.forEach(key => { if (caseHasStyle(pcCase, key, color)) value += 0.05; });
    // Sans demande de couleur : boîtier noir, comme la plupart des pièces. Une couleur inconnue n'est pas devinée.
    if (!meta.styles.includes('white')) value += color === 'black' ? 0.012 : (color === 'white' ? -0.05 : 0);
    return value;
}

function caseHasStyle(pcCase, key, color) {
    if (key === 'white' || key === 'black') return color === key;
    return CASE_STYLE_RE[key].test(nameOf(pcCase));
}

function lowTrustMalus(product) {
    return LOW_TRUST_BRAND_RE.test(nameOf(product)) ? -0.08 : 0;
}

const NO_GPU_LOAD = { tdp: 250 };
// Consommation prévue : carte graphique choisie, carte à venir (~250 W), ou rien pour un PC de bureau.
function gpuLoad(gpu, meta) {
    return gpu || (meta.integrated ? { tdp: 0 } : NO_GPU_LOAD);
}

// Avec une carte graphique, l'assistant part de la puissance conseillée, pas du minimum de la marque.
function psuFloor(est, gpu) {
    return gpu ? est.adviseWatts : est.minimumWatts;
}

// Pièces qui ne changent pas la vitesse du PC : chaque euro de plus doit vraiment servir.
// Prix et stock de plus de 24 h : à valeur égale, une pièce relue récemment passe devant.
const OLD_OFFER_MALUS = 0.012;
// Taille de SSD fixée : un modèle bien plus cher de la même taille n'apporte presque rien.
const SIZED_STORAGE_WASTE = 0.5;
const WASTE = { case: 0.5, psu: 0.35, cooling: 0.4, motherboard: 0.2, storage: 0.15 };

function partValue(category, entry, ctx) {
    const { meta, cpu, est } = ctx;
    const product = entry.p;
    const trust = lowTrustMalus(product) - (entry.old ? OLD_OFFER_MALUS : 0) + (category === 'case' ? 0 : colorMalus(product, meta)) - (category === 'storage' && meta.storageGo ? SIZED_STORAGE_WASTE : (WASTE[category] || 0)) * entry.price / Math.max(meta.pcBudget, 800);
    switch (category) {
        case 'ram': return trust + ramValue(product, meta, cpu, entry.sticks);
        case 'storage': return trust + storageValue(product, meta);
        case 'motherboard': return trust + boardValue(product, meta, cpu);
        case 'psu': return trust + psuValue(product, meta, est);
        case 'cooling': return trust + coolingValue(product, meta, cpu);
        case 'case': return trust + caseValue(product, meta, entry.color);
        default: return trust;
    }
}

function pairValue(cpu, gpu, meta) {
    return Math.log(Math.max(1, pairPower(cpu, gpu, meta))) + cpuExtras(cpu, meta) + (gpu ? gpuExtras(gpu, meta) + lowTrustMalus(gpu) : 0);
}

/* ============================================
   COMPATIBILITÉ
   ============================================ */

export function caseFitsBuild(pcCase, mb, gpu, cooling) {
    if (!pcCase || !mb || !cooling) return false;
    if (!Array.isArray(pcCase.formFactors) || !pcCase.formFactors.length || caseFormFactorMismatch(pcCase, mb)) return false;
    return !gpuTooLong(pcCase, gpu) && !coolerTooHigh(pcCase, cooling) && !radiatorTooLarge(pcCase, cooling);
}

function buildIsValid(parts, meta) {
    const cpu = parts.cpu.p;
    const gpu = parts.gpu ? parts.gpu.p : null;
    const mb = parts.motherboard.p;
    if (cpu.socket !== mb.socket || !(cpu.ramTypes || []).includes(mb.ramType)) return false;
    if (parts.ram.p.type !== mb.ramType) return false;
    if (!(parts.cooling.p.sockets || []).includes(cpu.socket)) return false;
    if (num(parts.cooling.p.tdpRating) < coolingNeed(cpu)) return false;
    if (num(parts.psu.p.wattage) < psuFloor(psuEstimate(cpu, gpuLoad(gpu, meta)), gpu)) return false;
    if (meta.integrated && !gpu && !cpuHasGraphics(cpu)) return false;
    return caseFitsBuild(parts.case.p, mb, gpu, parts.cooling.p);
}

/* ============================================
   LISTES DE PIÈCES
   ============================================ */

function productAllowed(p, category, meta) {
    const name = nameOf(p);
    switch (category) {
        case 'cpu':
            if (num(p.perfScore) <= MIN_CPU_PERF) return false;
            return !meta.integrated || cpuHasGraphics(p);
        case 'gpu':
            if (INTEL_GPU_RE.test(name)) return false;
            return num(p.perfScore) >= (meta.gamingProfile ? MIN_GAMING_GPU_PERF : MIN_GPU_PERF);
        case 'ram':
            return String(p.formFactor || '').toUpperCase() !== 'SODIMM' && num(p.capacityGo) >= 16;
        case 'storage':
            if (meta.storageGo && storageSizeOf(num(p.capacityGo)) !== meta.storageGo) return false;
            return !BUDGET_LOW_END_STORAGE_RE.test(name) && num(p.capacityGo) >= 480;
        // Boîtiers sans dimensions publiées : on ne peut pas vérifier que tout rentre.
        case 'case': return !p.specsPartial;
        // Petites alimentations SFX / TFX : elles ne se fixent pas dans un boîtier classique sans adaptateur.
        case 'psu': return !/\b(?:sfx|tfx|flex)\b/i.test(name);
        case 'cooling': return num(p.tdpRating) > 0;
        default: return true;
    }
}

function categoryEntries(ctx, category, meta, opts) {
    const list = [];
    for (const p of ctx.byCategory[category] || []) {
        if (!productAllowed(p, category, meta)) continue;
        if (category === 'cpu' && opts.excludeSockets && opts.excludeSockets.includes(p.socket)) continue;
        const usable = budgetUsableOffers(ctx.offersFor(p.id), ctx.nowMs, opts);
        if (!usable.length) continue;
        let best = usable[0];
        if (category === 'case' && usable.length > 1) {
            // Une même fiche mélange parfois le noir et le blanc : on prend la couleur voulue si le prix reste proche.
            const wanted = meta.styles.includes('white') ? 'white' : 'black';
            const malus = o => ({ [wanted]: 0, '': 4 })[ctx.colorOf(p, o)] ?? 25;
            best = usable.reduce((a, b) => (b.cost.rank + malus(b.o) < a.cost.rank + malus(a.o) ? b : a));
        }
        const entry = entryFrom(p, best.o, best.cost);
        entry.old = !best.fresh;
        if (category === 'case') entry.color = ctx.colorOf(p, best.o);
        if (category === 'ram') entry.sticks = ctx.sticksOf(p, best.o);
        list.push(entry);
    }
    // Marques peu fiables : gardées seulement s'il n'y a rien d'autre.
    const trusted = list.filter(e => !LOW_TRUST_BRAND_RE.test(nameOf(e.p)));
    return (trusted.length ? trusted : list).sort((a, b) => a.rank - b.rank);
}

function entryFrom(p, offer, cost) {
    return { p, price: num(offer.price), ship: cost.ship, shipEstimated: cost.shipEstimated, delivery: cost.delivery, rank: cost.rank, offer };
}

function buildPools(ctx, meta, opts) {
    const pools = {};
    const missing = [];
    for (const category of CATEGORY_ORDER) {
        if (category === 'gpu' && (meta.noGpu || meta.integrated)) { pools.gpu = []; continue; }
        pools[category] = categoryEntries(ctx, category, meta, opts);
        if (category === 'gpu' && opts.recentGpu) pools.gpu = pools.gpu.filter(e => gpuIsRecent(e.p));
        if (!pools[category].length) missing.push(category);
    }
    return { pools, missing };
}

// Âge de prix accepté : 24 h si la personne le demande, sinon 7 jours,
// et plus seulement si une catégorie est presque vide. Les prix anciens sont signalés à l'écran.
function pickMaxAge(ctx, besoins, prefs, allowMarketplace) {
    // Une taille de SSD rare ne doit pas faire accepter des prix plus vieux pour toutes les pièces.
    const meta = { ...besoins, storageGo: 0 };
    if (prefs.priceAge === 'fresh') return BUDGET_FRESH_H;
    for (const maxAgeH of AGE_STEPS_H) {
        const enough = CATEGORY_ORDER.every(category => {
            if (category === 'gpu' && (meta.noGpu || meta.integrated)) return true;
            let count = 0;
            for (const p of ctx.byCategory[category] || []) {
                if (!productAllowed(p, category, meta)) continue;
                if (ctx.offersFor(p.id).some(o => budgetOfferEligible(o, ctx.nowMs, { maxAgeH, allowMarketplace })) && ++count >= MIN_CHOICES_PER_CATEGORY) return true;
            }
            return false;
        });
        if (enough) return maxAgeH;
    }
    return AGE_STEPS_H[AGE_STEPS_H.length - 1];
}

// Enlève les pièces inutiles : une autre pièce compatible au même endroit est moins chère et au moins aussi bonne.
function keepUseful(list, groupOf, scoresOf) {
    const rows = list.map(e => ({ e, group: groupOf(e.p), scores: scoresOf(e.p, e) }));
    const kept = [];
    for (const row of rows) {
        const beaten = kept.some(k => k.group === row.group && k.e.rank <= row.e.rank && k.scores.every((s, i) => s >= row.scores[i]));
        if (!beaten) kept.push(row);
    }
    return kept.map(row => row.e);
}

const big = value => dimValue(value) || 0;

function usefulPools(pools, meta) {
    const smallCpu = { name: '', tdp: 65 };
    const est = { peakWatts: 0 };
    return {
        cpu: keepUseful(pools.cpu, p => p.socket + '|' + (p.ramTypes || []).join('/'),
            p => [num(p.perfScore) + cpuExtras(p, meta) * 50, meta.workShare > 0 ? cpuMultiScore(p) : 0, -cpuPowerProfile(p).peak]),
        gpu: keepUseful(pools.gpu, () => '', p => [num(p.perfScore), num(p.vramGo), gpuExtras(p, meta), -num(p.tdp) - 40 * (num(p.perfScore) < 40 ? 0 : 1), meta.compact ? -num(p.length) : 0]),
        motherboard: keepUseful(pools.motherboard, p => [p.socket, p.ramType, p.formFactor].join('|'),
            p => [boardLevel(p), boardValue(p, meta, smallCpu) + lowTrustMalus(p) + colorMalus(p, meta)]),
        ram: keepUseful(pools.ram, p => p.type, (p, e) => [Math.min(2, e.sticks), ramValue(p, meta, smallCpu, e.sticks) + lowTrustMalus(p) + colorMalus(p, meta)]),
        storage: keepUseful(pools.storage, () => '', p => [storageValue(p, meta) + lowTrustMalus(p)]),
        psu: keepUseful(pools.psu, () => '', p => [num(p.wattage), -num(p.wattage), psuValue(p, meta, est) + lowTrustMalus(p) + colorMalus(p, meta)]),
        case: keepUseful(pools.case, p => [...(p.formFactors || [])].sort().join('/'),
            (p, e) => [caseValue(p, meta, e.color) + lowTrustMalus(p), big(p.maxGpuLength), big(p.maxCoolerHeight), big(p.maxRadiator)]),
        cooling: keepUseful(pools.cooling, p => p.coolerType + '|' + [...(p.sockets || [])].sort().join('/'),
            p => [num(p.tdpRating), -(dimValue(p.heightMm) || (p.coolerType === 'air' ? 999 : 0)), -big(p.radiatorMm), lowTrustMalus(p)])
    };
}

/* ============================================
   RECHERCHE DE LA MEILLEURE CONFIG
   ============================================ */

const REST = ['motherboard', 'ram', 'storage', 'psu', 'cooling', 'case'];

function restValue(parts, ctx) {
    let value = 0;
    for (const category of REST) value += partValue(category, parts[category], ctx);
    return value;
}

// Config complète la moins chère autour d'un processeur, d'une carte graphique et d'un type de mémoire.
function cheapestStart(cpuE, gpuE, ramType, lists, meta) {
    const boards = lists.motherboard.filter(e => e.p.ramType === ramType);
    const ram = lists.ram.find(e => e.p.type === ramType);
    if (!boards.length || !ram || !lists.psu.length || !lists.storage.length) return null;
    let best = null;
    for (const cooling of lists.cooling.slice(0, 12)) {
        const seen = new Set();
        for (const motherboard of boards) {
            if (seen.has(motherboard.p.formFactor)) continue;
            seen.add(motherboard.p.formFactor);
            const pcCase = lists.case.find(e => caseFitsBuild(e.p, motherboard.p, gpuE ? gpuE.p : null, cooling.p));
            if (!pcCase) continue;
            const cost = cooling.rank + motherboard.rank + pcCase.rank;
            if (!best || cost < best.cost) best = { cost, cooling, motherboard, case: pcCase };
        }
    }
    if (!best) return null;
    const parts = { cpu: cpuE };
    if (gpuE) parts.gpu = gpuE;
    return Object.assign(parts, { motherboard: best.motherboard, ram, storage: lists.storage[0], psu: lists.psu[0], case: best.case, cooling: best.cooling });
}

// Change une pièce à la fois tant que la config devient meilleure (ou moins chère si elle dépasse le budget).
function improve(parts, lists, meta, budget, ctx) {
    const base = pairValue(parts.cpu.p, parts.gpu ? parts.gpu.p : null, meta);
    let current = parts;
    let total = partsTotal(current);
    let value = restValue(current, ctx);
    const noteOf = (v, t) => base + v - meta.thrift * t / budget;
    for (let guard = 0; guard < 40; guard++) {
        let best = null;
        for (const category of REST) {
            const now = partValue(category, current[category], ctx);
            for (const option of lists[category]) {
                if (option === current[category]) continue;
                if (category === 'ram' && option.p.type !== current.motherboard.p.ramType) continue;
                if (category === 'motherboard' && option.p.ramType !== current.ram.p.type) continue;
                if (category === 'case' && !caseFitsBuild(option.p, current.motherboard.p, current.gpu ? current.gpu.p : null, current.cooling.p)) continue;
                if (category === 'motherboard' && caseFormFactorMismatch(current.case.p, option.p)) continue;
                if (category === 'cooling' && !caseFitsBuild(current.case.p, current.motherboard.p, current.gpu ? current.gpu.p : null, option.p)) continue;
                const gain = partValue(category, option, ctx) - now;
                // Au-dessus du budget : seule une baisse de prix compte.
                if (total > budget ? option.rank >= current[category].rank + 10 : gain <= 0 && option.price >= current[category].price + 10) continue;
                const test = { ...current, [category]: option };
                const testTotal = partsTotal(test);
                const step = total > budget ? total - testTotal : noteOf(value + gain, testTotal) - noteOf(value, total);
                if (total <= budget && testTotal > budget) continue;
                if (step <= 1e-6) continue;
                // Le meilleur rapport gain / prix passe d'abord.
                const extra = testTotal - total;
                const ratio = total > budget ? step : (extra > 0 ? step / extra : 1000 + step);
                if (!best || ratio > best.ratio) best = { ratio, test, testTotal, value: value + gain };
            }
        }
        if (!best) break;
        current = best.test;
        total = best.testTotal;
        value = best.value;
    }
    return { parts: current, total, note: noteOf(value, total) };
}

// Deux changements à la fois : baisser une pièce pour en monter une autre (ex. boîtier moins cher, SSD plus grand).
function improvePairs(found, lists, meta, budget, ctx) {
    let current = found;
    for (let guard = 0; guard < 6; guard++) {
        let best = null;
        const list = REST.flatMap(category => lists[category].map(option => ({ category, option, gain: partValue(category, option, ctx) - partValue(category, current.parts[category], ctx) })))
            .filter(x => x.option !== current.parts[x.category]);
        const ups = list.filter(x => x.gain > 0.005);
        const downs = list.filter(x => x.option.price < current.parts[x.category].price - 3 && x.gain > -0.08);
        for (const up of ups) {
            for (const down of downs) {
                if (up.category === down.category) continue;
                const gain = up.gain + down.gain;
                if (gain <= 0.004) continue;
                const parts = { ...current.parts, [up.category]: up.option, [down.category]: down.option };
                if (parts.ram.p.type !== parts.motherboard.p.ramType) continue;
                const total = partsTotal(parts);
                const note = current.note + gain - meta.thrift * (total - current.total) / budget;
                if (total > budget || note <= current.note + 0.002 || (best && note <= best.note)) continue;
                if (!caseFitsBuild(parts.case.p, parts.motherboard.p, parts.gpu ? parts.gpu.p : null, parts.cooling.p)) continue;
                best = { parts, total, note };
            }
        }
        if (!best) return current;
        current = best;
    }
    return current;
}

// Garde les mêmes pièces mais cherche les boutiques qui font baisser le total (port partagé compris).
function optimizeShops(parts, ctx, opts) {
    const categories = CATEGORY_ORDER.filter(category => parts[category]);
    const originals = new Map();
    const copy = offer => {
        const cost = budgetOfferCost(offer, ctx.nowMs);
        const c = { ...offer, price: round2(cost.rank - cost.ship) };
        originals.set(c, offer);
        return c;
    };
    const result = optimizeBasketOffers(
        categories.map(category => copy(parts[category].offer)),
        categories.map(category => {
            const seen = new Map();
            const same = o => (category !== 'case' || ctx.colorOf(parts[category].p, o) === parts[category].color) && (category !== 'ram' || ctx.sticksOf(parts[category].p, o) === parts[category].sticks);
            budgetUsableOffers(ctx.offersFor(parts[category].p.id), ctx.nowMs, opts).filter(({ o }) => same(o)).forEach(({ o }) => { if (!seen.has(o.merchant)) seen.set(o.merchant, o); });
            return [...seen.values()].slice(0, 8).map(copy);
        }),
        BUDGET_SHIPPING_FALLBACK
    );
    if (!result.changed) return parts;
    const next = { ...parts };
    categories.forEach((category, i) => {
        const offer = originals.get(result.selection[i]);
        if (offer && offer !== parts[category].offer) next[category] = { ...entryFrom(parts[category].p, offer, budgetOfferCost(offer, ctx.nowMs)), color: parts[category].color, sticks: parts[category].sticks };
    });
    return partsTotal(next) <= partsTotal(parts) ? next : parts;
}

function searchBuild(ctx, pools, meta, budget, opts) {
    const lists = usefulPools(pools, meta);
    const gpus = meta.noGpu || meta.integrated ? [null] : lists.gpu;
    let best = null;
    let cheapest = null;
    // Les paires les plus prometteuses d'abord : on peut alors ignorer vite les autres.
    const pairs = [];
    for (const cpuE of lists.cpu) {
        for (const gpuE of gpus) {
            const cost = cpuE.price + (gpuE ? gpuE.price : 0);
            pairs.push({ cpuE, gpuE, cost, value: pairValue(cpuE.p, gpuE ? gpuE.p : null, meta) - meta.thrift * cost / budget });
        }
    }
    pairs.sort((a, b) => b.value - a.value);
    const MAX_REST = 0.45 + (meta.wifi ? 0.08 : 0) + (meta.compact ? 0.11 : 0) + (meta.silent ? 0.06 : 0) + meta.styles.length * 0.05;
    const minPrice = category => (lists[category].length ? Math.min(...lists[category].map(e => e.price)) : 0);
    const minRest = REST.reduce((sum, category) => sum + minPrice(category), 0);
    for (const pair of pairs) {
        const { cpuE, gpuE } = pair;
        const floor = pair.cost + minRest;
        if (best && pair.value + MAX_REST - meta.thrift * minRest / budget <= best.note) continue;
        if (floor > budget && cheapest && floor >= cheapest.total) continue;
        const cpu = cpuE.p;
        const gpu = gpuE ? gpuE.p : null;
        // En jeu, un processeur trop faible briderait la carte graphique.
        if (gpu && meta.gamingProfile && num(cpu.perfScore) < cpuNeededFor(gpu, meta)) continue;
        const est = psuEstimate(cpu, gpuLoad(gpu, meta));
        const need = coolingNeed(cpu);
        const pairLists = {
            motherboard: lists.motherboard.filter(e => boardLevel(e.p) >= boardLevelNeeded(cpu) && e.p.socket === cpu.socket && (cpu.ramTypes || []).includes(e.p.ramType)),
            ram: lists.ram,
            storage: lists.storage,
            psu: lists.psu.filter(e => num(e.p.wattage) >= psuFloor(est, gpu)),
            case: lists.case,
            cooling: lists.cooling.filter(e => (e.p.sockets || []).includes(cpu.socket) && num(e.p.tdpRating) >= need)
        };
        const valueCtx = { meta, cpu, est };
        for (const ramType of cpu.ramTypes || []) {
            const start = cheapestStart(cpuE, gpuE, ramType, pairLists, meta);
            if (!start) continue;
            const found = improve(start, pairLists, meta, budget, valueCtx);
            if (found.total > budget) {
                if (!cheapest || found.total < cheapest.total) cheapest = found;
                continue;
            }
            if (!best || found.note > best.note) best = { ...found, pairLists, valueCtx };
        }
    }
    if (!best) return { best: null, cheapest };
    // Dernier passage : meilleures boutiques, puis réutilisation de l'argent gagné.
    for (let pass = 0; pass < 2; pass++) {
        const shops = optimizeShops(best.parts, ctx, opts);
        const again = improvePairs(improve(shops, best.pairLists, meta, budget, best.valueCtx), best.pairLists, meta, budget, best.valueCtx);
        best = { ...best, ...again };
    }
    best.parts = optimizeShops(best.parts, ctx, opts);
    best.total = partsTotal(best.parts);
    return { best, cheapest };
}

/* ============================================
   EXPLICATIONS EN FRANÇAIS SIMPLE
   ============================================ */

export function shortName(product) {
    return nameOf(product)
        .replace(/^(?:AMD|Intel)\s+/i, '')
        .replace(/\bGeForce\s+/i, '')
        .replace(/\bRadeon\s+/i, '');
}

export function gpuChip(gpu) {
    const m = nameOf(gpu).match(/\b(?:RTX|GTX|RX)\s*\d{3,4}(?:\s*(?:Ti\s*Super|Ti|Super|XTX|XT|GRE))?/i);
    return m ? m[0].replace(/\s+/g, ' ') : shortName(gpu);
}

function sizeLabel(go) {
    return go >= 1000 ? `${String(Math.round(go / 100) / 10).replace('.', ',')} To` : `${go} Go`;
}

// Une ou deux phrases par pièce : à quoi elle sert et pourquoi celle-ci.
function explainPart(category, parts, meta) {
    const p = parts[category].p;
    const cpu = parts.cpu.p;
    const gpu = parts.gpu ? parts.gpu.p : null;
    switch (category) {
        case 'cpu': {
            const cores = cpuCores(p);
            const coreText = cores ? `${cores} cœurs. ` : '';
            if (meta.officeOnly) return meta.integrated ? `${coreText}Il affiche l'image tout seul : pas besoin de carte graphique.` : `${coreText}Largement assez rapide pour la bureautique.`;
            if (meta.usage === 'creation' || meta.workShare >= 0.3) return `${coreText}Plus il y a de cœurs, plus le montage et les rendus vont vite.`;
            if (!gpu) return `${coreText}Prêt à accueillir une bonne carte graphique.`;
            if (/x3d/i.test(nameOf(p))) return `${coreText}Sa grosse mémoire interne (X3D) aide beaucoup dans les jeux.`;
            if (meta.jeux.includes('fps') || meta.jeux.includes('gestion')) return `${coreText}Il compte beaucoup pour tes jeux, et il suit la ${gpuChip(gpu)}.`;
            return `${coreText}Assez rapide pour ne pas freiner la ${gpuChip(gpu)}.`;
        }
        case 'gpu': {
            const vram = num(p.vramGo);
            const vramText = (gpuIsRecent(p) ? 'Nouvelle génération. ' : 'Ancienne génération. ') + (vram ? `${vram} Go de mémoire vidéo. ` : '');
            if (meta.usage === 'creation') return `${vramText}Elle accélère le montage, les effets et la 3D.`;
            if (meta.officeOnly) return `${vramText}Elle suffit pour l'affichage et les petits jeux.`;
            const low = vram && vram < 12 && meta.resolution !== '1080p';
            return `${vramText}C'est la pièce qui compte le plus pour jouer${low ? `. En ${BUDGET_RES_LABELS[meta.resolution]}, baisse les textures dans les gros jeux` : ''}.`;
        }
        case 'motherboard': {
            const bits = [`Compatible avec le processeur (${p.socket}) et la mémoire ${p.ramType}.`];
            const level = boardLevel(p);
            if (!meta.officeOnly) bits.push(level >= 2 ? 'Modèle solide, au-dessus de l\'entrée de gamme.' : 'Modèle simple : l\'argent va d\'abord aux pièces qui comptent le plus.');
            if (WIFI_BOARD_RE.test(nameOf(p))) bits.push('Wi-Fi intégré.');
            else if (!meta.wifi) bits.push('Internet par câble : son nom n\'indique pas de Wi-Fi.');
            if (p.socket === 'AM5') bits.push('Tu pourras changer de processeur plus tard.');
            return bits.join(' ');
        }
        case 'ram': {
            const go = num(p.capacityGo);
            const sticks = parts.ram.sticks;
            const use = go >= 32 ? 'À l\'aise pour les jeux récents et plusieurs logiciels ouverts.' : 'Suffisant pour la plupart des usages.';
            return `${use} ${sticks >= 2 ? `Kit de ${sticks} barrettes de ${go / sticks} Go : elles travaillent ensemble (double canal).` : sticks === 1 ? `Une seule barrette de ${go} Go : la DDR5 est très chère en ce moment, l'argent va aux autres pièces. Ajoute la même plus tard pour doubler la mémoire et aller plus vite.` : 'Nombre de barrettes non écrit par la boutique : vérifie sur la fiche.'}`;
        }
        case 'storage': {
            const quality = {
                top: ' Mémoire TLC avec cache DRAM : il garde une bonne vitesse sur les gros fichiers et supporte beaucoup d\'écritures.',
                tlc: ' Mémoire TLC : plus solide que la QLC.',
                qlc: ' Mémoire QLC : moins cher, mais plus lent sur les gros fichiers.'
            }[ssdLevel(p)] || ' Type de mémoire non vérifié : regarde la fiche.';
            return `${sizeLabel(num(p.capacityGo))} pour Windows, tes jeux et tes fichiers. ${p.interface === 'NVMe' ? 'Format NVMe : très rapide.' : 'Format SATA : moins rapide qu\'un NVMe.'}${quality}`;
        }
        case 'psu': {
            const est = psuEstimate(cpu, gpuLoad(gpu, meta));
            const later = !gpu && !meta.integrated ? ' (carte graphique à venir comprise)' : '';
            const cert = psuCertification(p);
            return `Le PC demande environ ${est.peakWatts} W au maximum${later} : il reste de la marge. ${cert ? `Certification ${psuCertificationText(cert)} confirmée par la marque.` : 'Certification annoncée par la boutique, non vérifiée.'}`;
        }
        case 'case': {
            const bits = parts.case.color ? [] : ['Couleur non écrite par la boutique : regarde la photo.'];
            if (gpu && dimValue(gpu.length) && dimValue(p.maxGpuLength)) bits.push(`La carte graphique (${gpu.length} mm) rentre : il y a ${p.maxGpuLength} mm de place.`);
            else bits.push('Toutes les pièces choisies rentrent dedans.');
            if (meta.compact && caseIsCompact(p)) bits.push('Petit format, comme demandé.');
            if (meta.silent && SILENT_CASE_RE.test(nameOf(p))) bits.push('Modèle connu pour être discret.');
            return bits.join(' ');
        }
        case 'cooling': {
            const peak = Math.max(num(cpu.tdp), cpuPowerProfile(cpu).peak);
            return `${p.coolerType === 'aio' ? 'Watercooling' : 'Ventirad'} prévu pour ${p.tdpRating} W, le processeur en demande ${peak} W au maximum.`;
        }
        default: return '';
    }
}

// Résumé en une phrase, affiché en haut de la config.
function explainBuild(parts, meta) {
    const cpu = parts.cpu.p;
    const gpu = parts.gpu ? parts.gpu.p : null;
    if (meta.officeOnly) return 'Un PC simple et rapide pour internet, les documents et les vidéos.';
    if (!gpu) return `Une base complète avec un ${shortName(cpu)}, prête à recevoir une carte graphique.`;
    if (meta.usage === 'creation') return `Un PC pour créer : ${shortName(cpu)} et ${gpuChip(gpu)}, avec ${parts.ram.p.capacityGo} Go de mémoire.`;
    const perf = num(gpu.perfScore);
    const comfort = { '1080p': [30, 39], '1440p': [39, 50], '4k': [58, 74] }[meta.resolution];
    const res = BUDGET_RES_LABELS[meta.resolution];
    const level = perf >= comfort[1] ? `à l'aise en ${res}` : (perf >= comfort[0] ? `correcte en ${res}, en réglant bien les jeux lourds` : `un peu juste en ${res} dans les jeux lourds`);
    if (meta.jeux.length === 1 && meta.jeux[0] === 'legers') return `La ${gpuChip(gpu)} suffit largement pour des jeux légers en ${res}. Pas besoin de dépenser plus.`;
    return `La ${gpuChip(gpu)} est ${level}, et le ${shortName(cpu)} suit derrière.`;
}

export function budgetCompatibilityChecks(components, meta) {
    const cpu = components.cpu.p;
    const gpu = components.gpu ? components.gpu.p : null;
    const mb = components.motherboard.p;
    const ram = components.ram.p;
    const psu = components.psu.p;
    const pcCase = components.case.p;
    const cooling = components.cooling.p;
    const checks = [];
    const add = (label, detail, state) => checks.push({ label, detail, state });

    const cpuOk = cpu.socket === mb.socket && (cpu.ramTypes || []).includes(mb.ramType);
    add('Processeur et carte mère', cpu.socket === mb.socket ? `même support ${cpu.socket}, mémoire ${mb.ramType}` : `${cpu.socket} contre ${mb.socket}`, cpuOk ? 'ok' : 'fail');
    add('Mémoire', `${ram.type} sur carte ${mb.ramType}, ${num(ram.modules) || 1} barrette${num(ram.modules) > 1 ? 's' : ''}`, ram.type === mb.ramType ? 'ok' : 'fail');
    add('Carte mère dans le boîtier', `${mb.formFactor} dans ${(pcCase.formFactors || []).join(' / ')}`, caseFormFactorMismatch(pcCase, mb) ? 'fail' : 'ok');
    if (gpu) {
        const length = dimValue(gpu.length);
        const max = dimValue(pcCase.maxGpuLength);
        if (length != null && max != null) add('Longueur de la carte graphique', `${length} mm pour ${max} mm de place`, length > max ? 'fail' : (max - length < 10 ? 'warn' : 'ok'));
        else add('Longueur de la carte graphique', 'non publiée, à vérifier', 'warn');
    }
    if (cooling.coolerType === 'air') {
        const h = dimValue(cooling.heightMm);
        const max = dimValue(pcCase.maxCoolerHeight);
        if (h != null && max != null) add('Hauteur du ventirad', `${h} mm pour ${max} mm de place`, h <= max ? 'ok' : 'fail');
        else add('Hauteur du ventirad', 'non publiée, à vérifier', 'warn');
    } else {
        const r = dimValue(cooling.radiatorMm);
        const max = dimValue(pcCase.maxRadiator);
        if (r != null && max != null) add('Taille du radiateur', `${r} mm pour ${max} mm de place`, r <= max ? 'ok' : 'fail');
        else add('Taille du radiateur', 'non publiée, à vérifier', 'warn');
    }
    const est = psuEstimate(cpu, gpuLoad(gpu, meta));
    const watts = num(psu.wattage);
    add('Alimentation', `${watts} W pour ${est.peakWatts} W au maximum`, watts >= psuFloor(est, gpu) ? 'ok' : (watts >= est.minimumWatts ? 'warn' : 'fail'));
    const peak = Math.max(num(cpu.tdp), cpuPowerProfile(cpu).peak);
    const rating = num(cooling.tdpRating);
    add('Refroidissement', `${rating} W pour ${peak} W au maximum`, rating >= peak * 1.1 ? 'ok' : (rating >= peak ? 'warn' : 'fail'));
    if (!gpu && !(meta && meta.noGpu)) add('Affichage', cpuHasGraphics(cpu) ? 'le processeur affiche l\'image' : 'il faudra une carte graphique', cpuHasGraphics(cpu) ? 'ok' : 'warn');
    return checks;
}

const euro = value => `${Math.round(value).toLocaleString('fr-FR')} €`;

/* Moins cher chez un vendeur tiers (AliExpress, Amazon…) : on le dit, sans le mettre dans la config.
   Pour un SSD, on regarde aussi les modèles de même taille avec la même mémoire vérifiée. */
function cheaperThirdParty(ctx, category, entry) {
    if (!budgetOfferIsDirect(entry.offer)) return null;
    const here = entry.price + entry.ship;
    const level = category === 'storage' ? ssdLevel(entry.p) : '';
    const wanted = level === 'top' ? ['top'] : ['top', 'tlc'];
    const products = level === 'top' || level === 'tlc'
        ? (ctx.byCategory.storage || []).filter(p => p === entry.p || (p.interface === entry.p.interface && Math.abs(num(p.capacityGo) - num(entry.p.capacityGo)) <= 24 && wanted.includes(ssdLevel(p))))
        : [entry.p];
    let best = null;
    for (const p of products) {
        for (const { o, cost } of budgetUsableOffers(ctx.offersFor(p.id), ctx.nowMs, { allowMarketplace: true, maxAgeH: AGE_STEPS_H[0] })) {
            if (budgetOfferIsDirect(o) || here - cost.total < Math.max(6, here * 0.04) || entry.price - cost.total < 4) continue;
            if (!best || cost.total < best.total) best = { total: cost.total, merchant: o.merchant, seller: String(o.seller || '').trim(), url: o.url, ageH: offerAgeHours(o, ctx.nowMs), name: p === entry.p ? '' : p.name };
        }
    }
    return best;
}

function finalize(ctx, found, meta, prefs, extra) {
    const components = found.parts;
    const shipping = budgetShippingFor(CATEGORY_ORDER.map(category => components[category]));
    const seen = new Set();
    const parts = CATEGORY_ORDER.filter(category => components[category]).map(category => {
        const e = components[category];
        const ageH = offerAgeHours(e.offer, ctx.nowMs);
        const shop = e.offer.merchant;
        const first = !seen.has(shop);
        seen.add(shop);
        const direct = budgetOfferIsDirect(e.offer);
        const seller = String(e.offer.seller || '').trim();
        return {
            category,
            label: CATEGORY_LABELS[category],
            product: e.p,
            offer: e.offer,
            price: e.price,
            ship: shipping.detail.get(shop).ship,
            shipEstimated: shipping.detail.get(shop).estimated,
            shipOwner: first,
            delivery: e.delivery,
            updatedAt: e.offer.updatedAt,
            ageH,
            old: ageH > BUDGET_FRESH_H,
            thirdParty: !direct,
            shop,
            merchant: shop + (!direct && seller ? ` (${seller})` : ''),
            url: e.offer.url,
            why: explainPart(category, components, meta),
            sticks: e.sticks || 0,
            color: e.color || '',
            tip: cheaperThirdParty(ctx, category, e)
        };
    });
    const total = partsTotal(components);
    const merchants = [...shipping.detail.keys()];
    const oldParts = parts.filter(part => part.old);
    const thirdParts = parts.filter(part => part.thirdParty);
    const overBudget = total > meta.pcBudget + 0.005;

    // À savoir avant d'acheter : court et utile.
    const alerts = [];
    if (extra.autoNoGpu) {
        alerts.push(overBudget
            ? `Ce budget est trop petit pour du neuf : même sans carte graphique, il faut ${euro(total)}. Regarde l'occasion ou augmente le budget.`
            : `Pas de carte graphique neuve dans ce budget : avec une carte neuve, il faut au moins ${euro(extra.gpuMinTotal)}. Il te reste ${euro(meta.pcBudget - total)} pour une carte d'occasion (${BUDGET_USED_GPU_MODELS}).`);
    } else if (overBudget) {
        alerts.push(`Ce budget est trop petit : la config complète la moins chère coûte ${euro(total)}, soit ${euro(total - meta.pcBudget)} de plus.`);
    }
    if (!components.gpu && !cpuHasGraphics(components.cpu.p)) alerts.push('Ce processeur n\'affiche pas d\'image tout seul : il faut une carte graphique pour démarrer.');
    if (oldParts.length) {
        const maxDays = Math.max(1, Math.round(Math.max(...oldParts.map(part => part.ageH)) / 24));
        alerts.push(`${oldParts.length} prix sur ${parts.length} ${oldParts.length > 1 ? 'datent' : 'date'} de plus de 24 h (jusqu'à ${maxDays} jour${maxDays > 1 ? 's' : ''}). ${oldParts.length > 1 ? 'Ils ont' : 'Il a'} pu changer, et le stock aussi : ouvre la page de la boutique avant d'acheter.`);
    }
    if (components.ram.sticks === 1) alerts.push(`Mémoire : une seule barrette de ${num(components.ram.p.capacityGo)} Go (pas de double canal). Un kit de deux barrettes dépasse ce budget, ou obligerait à baisser une autre pièce.`);
    if (components.gpu && meta.gamingProfile && num(components.cpu.p.perfScore) < cpuNeededFor(components.gpu.p, meta)) alerts.push(`Déséquilibre : le ${shortName(components.cpu.p)} est un peu juste pour la ${gpuChip(components.gpu.p)}. Prends un processeur plus rapide.`);
    if (thirdParts.length) alerts.push(`${thirdParts.length} pièce${thirdParts.length > 1 ? 's sont vendues' : ' est vendue'} par un vendeur tiers. Vérifie sa note, le délai et la garantie.`);
    if (prefs.storageMissing) alerts.push(`Aucun SSD de ${sizeLabel(prefs.storageMissing)} en vente en ce moment : on en a pris un autre.`);
    const unmet = [];
    if (meta.wifi && !WIFI_BOARD_RE.test(nameOf(components.motherboard.p))) unmet.push('Wi-Fi intégré (ajoute une clé USB Wi-Fi)');
    if (meta.compact && !caseIsCompact(components.case.p)) unmet.push('boîtier compact');
    if (meta.silent && !SILENT_CASE_RE.test(nameOf(components.case.p))) unmet.push('boîtier silencieux');
    meta.styles.forEach(key => { if (!caseHasStyle(components.case.p, key, components.case.color)) unmet.push(BUDGET_AESTHETIC_LABELS[key].toLowerCase()); });
    if (unmet.length && !extra.autoNoGpu) alerts.push(`Pas trouvé dans ce budget, ou pas écrit dans le nom du produit : ${unmet.join(', ')}.`);
    if (extra.singleFailed) alerts.push('Aucune boutique ne vend toutes les pièces dans ce budget : la commande est répartie.');

    // Détails repliés.
    const tips = [];
    tips.push(`Livraison : ${euro(shipping.total)} au total, un envoi par boutique. ${[...shipping.detail.entries()].map(([shop, info]) => `${shop} ${info.ship === 0 ? 'offert' : euro(info.ship)}${info.estimated ? ' (estimé)' : ''}`).join(', ')}.`);
    tips.push(`Délai estimé : ${Math.min(...parts.map(part => part.delivery.min))} à ${Math.max(...parts.map(part => part.delivery.max))} jours ouvrés pour tout recevoir.`);
    const margin = meta.pcBudget - total;
    if (!overBudget && !extra.autoNoGpu && margin >= Math.max(40, meta.pcBudget * 0.04)) tips.push(`Il reste ${euro(margin)}. Dépenser plus n'apporterait pas grand-chose pour ton usage, sauf à passer à la gamme au-dessus.`);
    tips.push('Garantie : 2 ans minimum (garantie légale) chez un marchand professionnel de l\'Union européenne.');

    const cpu = components.cpu.p;
    const gpu = components.gpu ? components.gpu.p : null;
    const est = psuEstimate(cpu, gpuLoad(gpu, meta));
    return {
        profile: meta.discordUsage,
        profileLabel: meta.label,
        summary: explainBuild(components, meta),
        power: pairPower(cpu, gpu, meta),
        noGpu: !gpu,
        integrated: !gpu && meta.integrated,
        autoNoGpu: !!extra.autoNoGpu,
        gpuMinTotal: extra.gpuMinTotal || null,
        allowMarketplace: !!extra.opts.allowMarketplace,
        budget: prefs.budget,
        pcBudget: meta.pcBudget,
        periphBudget: prefs.periphBudget || 0,
        total,
        shippingTotal: shipping.total,
        marge: Math.max(0, round2(margin)),
        overBudget,
        oldCount: oldParts.length,
        gameWatts: est.gameWatts,
        peakWatts: est.peakWatts,
        parts,
        checks: budgetCompatibilityChecks(components, meta),
        merchants,
        alerts,
        tips,
        prefs,
        socket: cpu.socket,
        socketLabel: budgetSocketLabel(cpu.socket),
        shopMode: extra.opts.merchant ? 'single' : 'multi',
        singleMerchant: extra.opts.merchant || '',
        // Données gardées pour « Changer cette pièce ».
        engine: { ctx, components, meta, prefs, extra }
    };
}

export function budgetSocketLabel(socket) {
    const value = String(socket || '').trim();
    if (!value) return 'support inconnu';
    if (/^AM\d/i.test(value)) return `AMD ${value.toUpperCase()}`;
    if (/^LGA/i.test(value)) return `Intel ${value.toUpperCase()}`;
    return value;
}

/* ============================================
   CONFIGS PROPOSÉES
   ============================================ */

// Boîtier blanc seulement s'il est demandé, ou si les autres coûtent vraiment plus cher.
const WHITE_CASE_GAP = 25;
function withoutWhiteCases(result, meta) {
    const cases = result.pools.case || [];
    if (meta.styles.includes('white') || !cases.length) return result;
    const others = cases.filter(e => e.color !== 'white');
    if (others.length && Math.min(...others.map(e => e.rank)) <= Math.min(...cases.map(e => e.rank)) + WHITE_CASE_GAP) result.pools.case = others;
    return result;
}

function solveOne(ctx, prefs, budget, opts) {
    const meta = computeBudgetMeta({ ...prefs, pcBudget: budget });
    // D'abord avec les cartes graphiques de nouvelle génération. Les anciennes seulement si aucune nouvelle ne rentre.
    let { pools, missing } = withoutWhiteCases(buildPools(ctx, meta, { ...opts, recentGpu: opts.gpuStep !== 'all' }), meta);
    let found = missing.length ? { best: null, cheapest: null } : searchBuild(ctx, pools, meta, budget, opts);
    // Recherche par boutique : une seule étape à la fois, et seulement les configs dans le budget.
    if (opts.gpuStep && !found.best) return { missing };
    if (!opts.gpuStep && !found.best && !meta.noGpu && !meta.integrated) {
        ({ pools, missing } = withoutWhiteCases(buildPools(ctx, meta, opts), meta));
        if (!missing.length) found = searchBuild(ctx, pools, meta, budget, opts);
    }
    if (missing.length) return { missing };
    const { best, cheapest } = found;
    const extra = { opts };
    if (best) return { build: finalize(ctx, best, meta, prefs, extra), pools };
    if (!cheapest) return { missing: [] };
    if (meta.gamingProfile && !meta.noGpu) {
        // Aucune carte neuve ne rentre : base sans carte graphique, avec de l'argent gardé pour une carte d'occasion.
        const reserve = Math.min(320, Math.max(180, Math.round(budget * 0.35)));
        const baseMeta = { ...meta, noGpu: true, thrift: 0.6, compact: false, silent: false, styles: [] };
        const target = Math.max(200, budget - reserve);
        const base = searchBuild(ctx, pools, baseMeta, target, opts);
        const found = base.best || base.cheapest;
        if (found) return { build: finalize(ctx, found, { ...baseMeta, pcBudget: budget }, prefs, { opts, autoNoGpu: true, gpuMinTotal: cheapest.total }), pools };
    }
    return { build: finalize(ctx, cheapest, meta, prefs, extra), pools };
}

function solve(ctx, prefs, budget, opts) {
    if (prefs.shopMode !== 'single') return solveOne(ctx, prefs, budget, opts);
    const meta = computeBudgetMeta({ ...prefs, pcBudget: budget });
    const shops = new Set();
    for (const p of ctx.byCategory.motherboard || []) ctx.offersFor(p.id).forEach(o => { if (budgetOfferEligible(o, ctx.nowMs, opts)) shops.add(o.merchant); });
    let best = null;
    for (const gpuStep of meta.noGpu || meta.integrated ? ['all'] : ['recent', 'all']) {
        shops.forEach(merchant => {
            const res = solveOne(ctx, prefs, budget, { ...opts, merchant, gpuStep });
            if (!res.build) return;
            const note = noteOf(res.build, meta);
            if (!best || note > best.note) best = { ...res, note };
        });
        if (best) return best;
    }
    const res = solveOne(ctx, prefs, budget, opts);
    if (res.build) {
        res.build.engine.extra.singleFailed = true;
        res.build = finalize(ctx, { parts: res.build.engine.components }, res.build.engine.meta, prefs, res.build.engine.extra);
    }
    return res;
}

// Prix et stock lus depuis moins de 24 h d'abord. Les offres plus anciennes servent seulement
// si, sans elles, il n'y a pas de config complète ou si la puissance baisse beaucoup.
const FRESH_MIN_POWER = 0.8;
function solveFreshFirst(ctx, prefs, budget, opts) {
    if (opts.maxAgeH <= BUDGET_FRESH_H) return solve(ctx, prefs, budget, opts);
    const recent = solve(ctx, prefs, budget, { ...opts, maxAgeH: BUDGET_FRESH_H, swapAgeH: opts.maxAgeH }).build;
    const complete = recent && !recent.overBudget && !recent.autoNoGpu && !recent.engine.extra.singleFailed;
    // Une seule boutique : elle a été trouvée avec des prix récents, on s'arrête là.
    if (complete && prefs.shopMode === 'single') return { build: recent };
    const large = solve(ctx, prefs, budget, opts);
    if (!recent || !large.build || !large.build.oldCount) return large;
    if (recent.overBudget || recent.engine.extra.singleFailed || (recent.autoNoGpu && !large.build.autoNoGpu)) return large;
    return recent.power >= large.build.power * FRESH_MIN_POWER ? { build: recent } : large;
}

function noteOf(build, meta) {
    const c = build.engine.components;
    const cpu = c.cpu.p;
    const gpu = c.gpu ? c.gpu.p : null;
    return pairValue(cpu, gpu, meta) + restValue(c, { meta, cpu, est: psuEstimate(cpu, gpuLoad(gpu, meta)) }) - meta.thrift * build.total / meta.pcBudget;
}

export function readBudgetPrefs(rawPrefs) {
    const prefs = { games: [], software: [], aesthetic: [], ...rawPrefs };
    if (!Number.isFinite(prefs.budget) || prefs.budget < 200) return { inputError: 'Indique un budget valide (200 € minimum).' };
    if (prefs.budget > 15000) return { inputError: 'Budget trop élevé : reste sous 15 000 €.' };
    let periphBudget = 0;
    if (prefs.periphMode === 'included') {
        if (!Number.isFinite(prefs.periphAmount) || prefs.periphAmount < 0) return { inputError: 'Indique un montant valide pour l\'écran, le clavier et la souris.' };
        periphBudget = Math.min(prefs.periphAmount, prefs.budget);
    }
    const pcBudget = prefs.budget - periphBudget;
    if (pcBudget < 200) return { inputError: `Il ne reste que ${euro(pcBudget)} pour le PC. Réduis la part écran, clavier et souris, ou augmente le budget.` };
    return { prefs: { ...prefs, pcBudget, periphBudget } };
}

// Écart de puissance estimée entre deux configs, en pourcentage arrondi.
function powerGap(build, reference) {
    return Math.round((build.power / reference.power - 1) * 100);
}

/**
 * Propose jusqu'à quatre configs différentes :
 * - Recommandée : la meilleure pour l'usage, dans le budget ;
 * - Moins chère : même usage, avec environ 20 % de budget en moins ;
 * - Un cran au-dessus : un peu plus chère que le budget, seulement si le gain est net ;
 * - Autre plateforme : un processeur sur un autre support (AMD ou Intel).
 *
 * data = { products, offersFor(id) }
 */
// Jeux légers : un petit PC suffit. Au-delà de cette somme, on ne dépense pas le reste du budget.
const BUDGET_JEUX_LEGERS = { '1080p': 1000, '1440p': 1400, '4k': 2200 };

function budgetUtile(prefs, meta) {
    if (meta.usage !== 'gaming' || prefs.noGpu || meta.jeux.length !== 1 || meta.jeux[0] !== 'legers') return prefs.pcBudget;
    // Un grand SSD demandé s'ajoute, pour ne pas affaiblir le reste.
    const ssd = { 2000: 150, 4000: 500 }[meta.storageGo] || 0;
    return Math.min(prefs.pcBudget, BUDGET_JEUX_LEGERS[meta.resolution] + ssd);
}

export function buildAssistantConfigs(data, rawPrefs, nowMs = Date.now()) {
    const read = readBudgetPrefs(rawPrefs);
    if (read.inputError) return read;
    let { prefs } = read;
    const byCategory = {};
    data.products.forEach(p => { (byCategory[p.category] = byCategory[p.category] || []).push(p); });
    const cache = new Map();
    const facts = buildArticleFacts(data.products, data.offersFor);
    const ramById = new Map((byCategory.ram || []).map(p => [p.id, p]));
    // « modules » du catalogue : fiable depuis que les nombres inconnus y sont notés null.
    const modulesSure = (byCategory.ram || []).some(p => p.modules === null);
    const ctx = {
        anyRam: false,
        nowMs,
        byCategory,
        offersFor(id) {
            if (!cache.has(id)) {
                const all = data.offersFor(id);
                // Mémoire : un kit de deux barrettes au moins. En DDR5, très chère, une seule barrette reste possible, et c'est dit.
                const ram = ramById.get(id);
                cache.set(id, ram && !ctx.anyRam ? all.filter(o => ctx.sticksOf(ram, o) >= (ram.type === 'DDR5' ? 1 : 2)) : all);
            }
            return cache.get(id);
        },
        sticksOf: (p, offer) => ramSticks(offer) || (facts.get(articleKey(offer)) || {}).sticks || (modulesSure ? num(p.modules) : 0),
        colorOf: (p, offer) => colorOfText(String(offer.couleur || '')) || colorOfText(linkText(offer)) || (facts.get(articleKey(offer)) || {}).color || colorOfText(String(p.couleur || '')) || colorOfText(nameOf(p)),
        // Après une relecture du stock, on oublie les anciennes offres de la pièce.
        forget(id) {
            cache.delete(id);
            ctx.nowMs = Math.max(ctx.nowMs, Date.now());
        }
    };
    let meta = computeBudgetMeta(prefs);
    const allowMarketplace = !!prefs.allowMarketplace;
    // Aucun kit de deux barrettes nulle part : une seule barrette vaut mieux que pas de config, et la fiche le dit.
    if (!(byCategory.ram || []).some(p => productAllowed(p, 'ram', meta) && ctx.offersFor(p.id).some(o => budgetOfferEligible(o, ctx.nowMs, { allowMarketplace })))) {
        ctx.anyRam = true;
        cache.clear();
    }
    const opts = { allowMarketplace, maxAgeH: pickMaxAge(ctx, meta, prefs, allowMarketplace) };
    // Taille de SSD demandée mais en vente nulle part : on prend une autre taille, et on le dit.
    if (meta.storageGo && !categoryEntries(ctx, 'storage', meta, opts).length) {
        prefs = { ...prefs, storageGo: 0, storageMissing: meta.storageGo };
        meta = computeBudgetMeta(prefs);
    }
    let utile = budgetUtile(prefs, meta);
    let main = solveFreshFirst(ctx, prefs, utile, opts);
    // La petite somme ne suffit pas : on revient au budget donné.
    if (utile < prefs.pcBudget && (!main.build || main.build.overBudget || main.build.autoNoGpu)) {
        utile = prefs.pcBudget;
        main = solveFreshFirst(ctx, prefs, utile, opts);
    }
    // La config garde le vrai budget de la personne : « Il te reste » et « Changer » comptent dessus.
    const vraiBudget = build => (build && utile < prefs.pcBudget
        ? finalize(ctx, { parts: build.engine.components }, { ...build.engine.meta, pcBudget: prefs.pcBudget }, prefs, build.engine.extra) : build);
    main.build = vraiBudget(main.build);
    if (!main.build) {
        const names = (main.missing || []).map(category => CATEGORY_LABELS[category]).join(', ');
        return {
            none: true,
            message: (names ? `Aucune offre utilisable pour : ${names}.` : 'Aucune config compatible avec les offres actuelles.')
                + (prefs.priceAge === 'fresh' ? ' Essaie d\'accepter les prix de plus de 24 h.' : '')
                + (!allowMarketplace ? ' Tu peux aussi accepter les vendeurs tiers.' : '')
        };
    }
    let mainNote = 'Le meilleur choix pour ton usage, dans ton budget.';
    if (main.build.overBudget) mainNote = 'La config la moins chère possible pour cet usage.';
    else if (main.build.autoNoGpu) mainNote = 'Une base à compléter avec une carte graphique.';
    const best = Object.assign(main.build, { variantId: 'best', variantLabel: main.build.overBudget ? 'Prix minimum' : 'Recommandée', variantNote: mainNote, powerGap: 0 });
    const builds = [best];
    const signature = build => build.parts.map(part => part.product.id).join('|');
    // Une variante ne revient pas à une ancienne carte graphique si la config recommandée en a une nouvelle.
    const recent = build => !build.engine.components.gpu || gpuIsRecent(build.engine.components.gpu.p);
    const isNew = build => build && (recent(build) || !recent(best)) && builds.every(other => signature(other) !== signature(build));
    // Aperçu pendant les questions : la config recommandée suffit.
    if (prefs.preview) return { builds, prefs, maxAgeH: opts.maxAgeH };
    if (!best.overBudget && !best.autoNoGpu) {
        // Moins chère
        const eco = solveFreshFirst(ctx, prefs, Math.max(200, Math.round(best.total * 0.82)), opts).build;
        if (eco && !eco.overBudget && !eco.autoNoGpu && isNew(eco) && eco.total <= best.total * 0.93) {
            const gap = powerGap(eco, best);
            builds.push(Object.assign(eco, { variantId: 'eco', variantLabel: 'Moins chère', powerGap: gap, variantNote: `${euro(best.total - eco.total)} de moins, ${gap <= -2 ? `pour environ ${-gap} % de puissance en moins` : 'presque aussi puissante'}.` }));
        }
    }
    if (!meta.officeOnly && utile === prefs.pcBudget) {
        // Un cran au-dessus
        const target = best.autoNoGpu || best.overBudget ? Math.min((best.gpuMinTotal || best.total) + 60, prefs.pcBudget * 1.6) : prefs.pcBudget * 1.18;
        const plus = solveFreshFirst(ctx, prefs, Math.round(target), opts).build;
        const gap = plus ? powerGap(plus, best) : 0;
        const adds = plus && best.autoNoGpu && !plus.noGpu;
        if (plus && !plus.overBudget && !plus.autoNoGpu && isNew(plus) && plus.total > prefs.pcBudget && (gap >= 8 || adds)) {
            builds.push(Object.assign(plus, {
                variantId: 'plus', variantLabel: adds ? 'Avec carte graphique neuve' : 'Un cran au-dessus', powerGap: adds ? null : gap, aboveBudget: round2(plus.total - prefs.pcBudget),
                variantNote: adds ? `Il faut ${euro(plus.total - prefs.pcBudget)} de plus que ton budget, mais le PC est complet.` : `${euro(plus.total - prefs.pcBudget)} au-dessus de ton budget, pour environ ${gap} % de puissance en plus.`
            }));
        }
    }
    if (!best.overBudget) {
        // Autre plateforme
        const alt = vraiBudget(solveFreshFirst(ctx, prefs, utile, { ...opts, excludeSockets: [best.socket] }).build);
        if (alt && !alt.overBudget && alt.autoNoGpu === best.autoNoGpu && isNew(alt) && powerGap(alt, best) >= -25) {
            const gap = powerGap(alt, best);
            builds.push(Object.assign(alt, {
                variantId: 'alt-socket', variantLabel: `Version ${alt.socketLabel}`, powerGap: gap,
                variantNote: `Même budget avec un ${shortName(alt.engine.components.cpu.p)} au lieu du ${shortName(best.engine.components.cpu.p)}.${alt.socket === 'AM5' && best.socket !== 'AM5' ? ' Plus facile à faire évoluer.' : ''}`
            }));
        }
    }
    // Les chiffres au-dessus du budget se comparent au budget de départ.
    builds.forEach(build => { build.askedBudget = prefs.pcBudget; });
    return { builds, prefs, maxAgeH: opts.maxAgeH };
}

/* ============================================
   CHANGER UNE PIÈCE
   ============================================ */

// Propose jusqu'à 5 remplaçants compatibles avec le reste de la config.
export function alternativesFor(build, category) {
    const { ctx, components, meta, extra } = build.engine;
    const current = components[category];
    if (!current) return [];
    const est = psuEstimate(components.cpu.p, gpuLoad(components.gpu ? components.gpu.p : null, meta));
    const valueCtx = { meta, cpu: components.cpu.p, est };
    const valueOf = e => {
        if (category === 'cpu' || category === 'gpu') return pairValue(category === 'cpu' ? e.p : components.cpu.p, category === 'gpu' ? e.p : (components.gpu ? components.gpu.p : null), meta);
        return partValue(category, e, valueCtx);
    };
    const now = valueOf(current);
    const nowTotal = partsTotal(components);
    const rows = [];
    // SSD : on compare des modèles de la même taille. La taille se change à part (storageSizes).
    const size = category === 'storage' ? storageSizeOf(num(current.p.capacityGo)) : 0;
    for (const e of categoryEntries(ctx, category, size ? { ...meta, storageGo: size } : meta, { ...extra.opts, excludeSockets: null, maxAgeH: extra.opts.swapAgeH || extra.opts.maxAgeH })) {
        if (e.p.id === current.p.id) continue;
        const test = { ...components, [category]: e };
        if (!buildIsValid(test, meta)) continue;
        rows.push({ entry: e, delta: round2(partsTotal(test) - nowTotal), gain: valueOf(e) - now });
    }
    const picked = [];
    const familyOf = p => (category === 'gpu' ? gpuChip(p) + num(p.vramGo) : (category === 'cpu' ? p.name : p.id));
    const take = (tag, list) => {
        const row = list.find(r => !picked.some(other => familyOf(other.entry.p) === familyOf(r.entry.p)) && !(category === 'gpu' && familyOf(r.entry.p) === familyOf(current.p)));
        if (row) picked.push({ ...row, tag });
    };
    const cap = Math.max(40, current.price * 0.6);
    const cheaper = rows.filter(r => r.delta <= -3).sort((a, b) => (b.gain - b.delta / meta.pcBudget * 0.3) - (a.gain - a.delta / meta.pcBudget * 0.3));
    const better = rows.filter(r => r.gain > 0.004 && r.delta <= cap).sort((a, b) => (b.gain - b.delta / meta.pcBudget * 0.3) - (a.gain - a.delta / meta.pcBudget * 0.3));
    const near = rows.filter(r => Math.abs(r.delta) <= Math.max(25, current.price * 0.2)).sort((a, b) => b.gain - a.gain || a.delta - b.delta);
    take('Mieux', better);
    take('Moins cher', cheaper);
    take('Mieux', better);
    take('Proche', near);
    take('Moins cher', cheaper);
    return picked.sort((a, b) => a.delta - b.delta).map(r => ({
        id: r.entry.p.id, product: r.entry.p, merchant: r.entry.offer.merchant, price: r.entry.price, delta: r.delta, tag: r.tag,
        old: offerAgeHours(r.entry.offer, ctx.nowMs) > BUDGET_FRESH_H,
        sticks: r.entry.sticks || 0, color: r.entry.color || ''
    }));
}

// Pour chaque taille de SSD : le meilleur modèle pour cette config, et ce que cela change sur le total livré.
export function storageSizes(build) {
    const { ctx, components, meta, extra } = build.engine;
    const current = components.storage;
    const est = psuEstimate(components.cpu.p, gpuLoad(components.gpu ? components.gpu.p : null, meta));
    const nowTotal = partsTotal(components);
    const now = storageSizeOf(num(current.p.capacityGo));
    return STORAGE_SIZES.map(size => {
        if (size === now) return { size, id: current.p.id, price: current.price, delta: 0, current: true };
        let best = null;
        for (const e of categoryEntries(ctx, 'storage', { ...meta, storageGo: size }, { ...extra.opts, excludeSockets: null, maxAgeH: extra.opts.swapAgeH || extra.opts.maxAgeH })) {
            const test = { ...components, storage: e };
            if (!buildIsValid(test, meta)) continue;
            const delta = round2(partsTotal(test) - nowTotal);
            const note = partValue('storage', e, { meta: { ...meta, storageGo: size }, cpu: components.cpu.p, est }) - meta.thrift * delta / meta.pcBudget;
            if (!best || note > best.note) best = { size, id: e.p.id, price: e.price, delta, current: false, note };
        }
        return best;
        // Une petite taille plus chère qu'une grande n'est pas proposée.
    }).filter((s, i, all) => s && (s.current || !all.slice(i + 1).some(plus => plus && plus.delta <= s.delta)));
}

// Remplace une pièce et recalcule le total, les vérifications et les explications.
export function swapPart(build, category, productId) {
    const { ctx, components, meta, prefs, extra } = build.engine;
    const entry = categoryEntries(ctx, category, { ...meta, storageGo: 0 }, { ...extra.opts, excludeSockets: null, maxAgeH: extra.opts.swapAgeH || extra.opts.maxAgeH }).find(e => e.p.id === productId);
    if (!entry) return build;
    const parts = { ...components, [category]: entry };
    if (!buildIsValid(parts, meta)) return build;
    const next = finalize(ctx, { parts: optimizeShops(parts, ctx, extra.opts) }, meta, prefs, extra);
    return Object.assign(next, {
        variantId: build.variantId, variantLabel: 'Ta version', variantNote: 'Config modifiée par toi.', askedBudget: build.askedBudget,
        powerGap: null, custom: true
    });
}
