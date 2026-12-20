#!/usr/bin/env node
// Relevé cloud ciblé pour GitHub Actions : met à jour les offres existantes
// d'Infomax, Caseking et Alternate à partir du JSON-LD de leurs fiches produit.
//
// - 1 requête / 1,5 s par domaine, 1 lane par marchand (3 domaines en parallèle max) ;
// - budget temps strict (--max-minutes, 20 min par défaut) ;
// - validation de la donnée brute AVANT écriture : référence exacte (matchScore),
//   devise EUR, prix dans la plage de la catégorie, stock booléen publié, port
//   numérique ou inconnu, état neuf, URL http(s) du domaine attendu ;
// - aucune invention : une fiche sans JSON-LD exploitable ou bloquée laisse l'offre
//   inchangée et est comptée dans le rapport (cloud-report.json) ;
// - pas de dépendance payante, aucune écriture dans dist/ (le dépôt suffit).
//
// Usage :
//   node scripts/cloud-sync.mjs --merchants=Infomax,Caseking,Alternate --max-minutes=20
//   node scripts/cloud-sync.mjs --dry-run --limit=3 --report=cloud-report.json
//   HELPCONFIG_PUBLIC_DIR=/tmp/public node scripts/cloud-sync.mjs  (test sur copie)
import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractOfferFromHtml } from './extract-offer.mjs';
import { matchScore, sanitizeCatalog } from './update-prices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = process.env.HELPCONFIG_PUBLIC_DIR
    ? path.resolve(process.env.HELPCONFIG_PUBLIC_DIR)
    : path.join(ROOT, 'public');
const DATA_DIR = path.join(PUBLIC_DIR, 'data');
const PATHS = {
    components: path.join(DATA_DIR, 'components.json'),
    offers: path.join(DATA_DIR, 'offers.json'),
    history: path.join(DATA_DIR, 'price-history.json'),
    stats: path.join(DATA_DIR, 'stats.json'),
    health: path.join(DATA_DIR, 'health.json')
};

export const VALIDATED_MERCHANTS = [
    { name: 'Infomax', domain: 'infomaxparis.com', gapMs: 1500 },
    { name: 'Caseking', domain: 'caseking.de', gapMs: 1500 },
    { name: 'Alternate', domain: 'alternate.fr', gapMs: 1500 },
    { name: 'E.Leclerc', domain: 'e.leclerc', gapMs: 1500 },
    { name: 'Materiel.net', domain: 'materiel.net', gapMs: 1500 },
    { name: 'LDLC', domain: 'ldlc.com', gapMs: 1500 },
    { name: 'Rue du Commerce', domain: 'rueducommerce.fr', gapMs: 1500 },
    { name: 'Cybertek', domain: 'cybertek.fr', gapMs: 1500 },
    { name: 'Grosbill', domain: 'grosbill.com', gapMs: 1500 }
];

const UA = 'HelPConfigBot/1.0 (+https://helpconfig.netlify.app; releve JSON-LD)';
const FETCH_TIMEOUT_MS = 15000;
const BLOCK_RE = /(just a moment|cf-chl-|attention required!\s*\|\s*cloudflare|checking your browser|verify you are human|v[ée]rifiez que vous [êe]tes humain|access denied|request blocked|captcha-delivery)/i;
// Mêmes bornes larges que scripts/validate-data.mjs (garde-fou contre un prix parse erroné).
const PRICE_RANGE = {
    cpu: [20, 12000], gpu: [40, 25000], motherboard: [25, 3000], ram: [8, 2000],
    storage: [8, 5000], psu: [15, 1500], case: [15, 1500], cooling: [8, 1200]
};

function parseArgs(argv) {
    const args = new Map();
    for (const raw of argv) {
        if (!raw.startsWith('--')) continue;
        const eq = raw.indexOf('=');
        const key = (eq === -1 ? raw.slice(2) : raw.slice(2, eq)).trim();
        const value = eq === -1 ? true : raw.slice(eq + 1);
        args.set(key, value);
    }
    return {
        merchantsArg: typeof args.get('merchants') === 'string' ? args.get('merchants') : '',
        category: typeof args.get('category') === 'string' ? args.get('category').trim().toLowerCase() : '',
        limit: args.has('limit') ? Math.max(1, Number(args.get('limit')) || 1) : 0,
        maxMinutes: Math.min(25, Math.max(1, Number(args.get('max-minutes')) || 20)),
        gapMs: Math.max(500, Number(args.get('gap-ms')) || 1500),
        dryRun: args.has('dry-run'),
        reportPath: path.resolve(typeof args.get('report') === 'string' ? args.get('report') : path.join(ROOT, 'cloud-report.json'))
    };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const round2 = n => Math.round(n * 100) / 100;

// Les fiches Caseking sont en allemand/anglais : on aligne les couleurs sur les noms français
// du catalogue et on retire le « S » de « Alder Lake-S » (pas une variante du produit).
const COLOR_WORDS = [
    [/\bwei(?:ß|ss)\b/gi, 'blanc'], [/\bwhite\b/gi, 'blanc'],
    [/\bschwarz\b/gi, 'noir'], [/\bblack\b/gi, 'noir'],
    [/\bsilber\b/gi, 'argent'], [/\bsilver\b/gi, 'argent'],
    [/\bgrau\b/gi, 'gris'], [/\bgrey\b/gi, 'gris'], [/\bgray\b/gi, 'gris'],
    [/\bblau\b/gi, 'bleu'], [/\bblue\b/gi, 'bleu'],
    [/\brot\b/gi, 'rouge'], [/\bred\b/gi, 'rouge'],
    [/\bgr(?:ü|ue)n\b/gi, 'vert'], [/\bgreen\b/gi, 'vert'],
    [/\bgold(?:en)?\b/gi, 'or']
];
function alignTitleCaseking(text) {
    let t = String(text || '');
    t = t.replace(/\blake[-\s]?s\b/gi, 'lake');
    for (const [re, fr] of COLOR_WORDS) t = t.replace(re, fr);
    return t;
}
function cloudReferenceMatches(product, extractedName) {
    const alignedProduct = { ...product, name: alignTitleCaseking(product.name) };
    return matchScore(alignedProduct, alignTitleCaseking(extractedName)) != null;
}
const offerTotal = o => Number(o.price) + (o.shipping == null ? 0 : Number(o.shipping) || 0);
const safeHost = url => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };
const hostAllowed = (url, cfg) => {
    const host = safeHost(url);
    if (!host) return false;
    const domain = cfg.domain.toLowerCase();
    return host === domain || host.endsWith('.' + domain);
};

async function readJson(file, fallback) {
    try {
        return JSON.parse(await readFile(file, 'utf8'));
    } catch {
        return fallback;
    }
}

async function writeJson(file, data) {
    const text = JSON.stringify(data) + '\n';
    const tmp = `${file}.tmp-cloud`;
    try {
        await writeFile(tmp, text, 'utf8');
        await rename(tmp, file);
    } catch {
        await writeFile(file, text, 'utf8');
        const { rm } = await import('node:fs/promises');
        await rm(tmp, { force: true }).catch(() => {});
    }
}

async function fetchPage(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, {
            redirect: 'follow',
            signal: controller.signal,
            headers: {
                'User-Agent': UA,
                'Accept': 'text/html,application/xhtml+xml',
                'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.7',
                'Cache-Control': 'no-cache'
            }
        });
        const text = await res.text();
        return { status: res.status, ok: res.ok, headers: res.headers, text, finalUrl: res.url || url };
    } finally {
        clearTimeout(timer);
    }
}

// Valide la donnée brute extraite d'une fiche (JSON-LD uniquement) et retourne l'offre normalisée.
function validateExtractedOffer(product, cfg, page) {
    if (!hostAllowed(page.finalUrl, cfg)) {
        return { status: 'rejected', reason: 'redirection hors du domaine marchand' };
    }
    const extraction = extractOfferFromHtml(page.text, page.finalUrl);
    if (extraction.source !== 'json-ld' || !extraction.offers.length) {
        return { status: 'rejected', reason: 'pas de JSON-LD exploitable' };
    }
    let lastReason = 'aucune offre exploitable';
    for (const o of extraction.offers) {
        if (!o || typeof o !== 'object') continue;
        const name = String(o.name || '').replace(/\s+/g, ' ').trim();
        if (!name) { lastReason = 'nom manquant'; continue; }
        if (o.condition === 'used' || o.condition === 'refurbished') {
            lastReason = 'état occasion/reconditionné refusé';
            continue;
        }
        if (!cloudReferenceMatches(product, name)) {
            lastReason = 'référence produit non exacte';
            continue;
        }
        const currency = String(o.currency || '').toUpperCase();
        if (currency !== 'EUR') { lastReason = `devise refusée (${currency || 'inconnue'})`; continue; }
        const price = Number(o.price);
        if (!Number.isFinite(price) || price <= 0) { lastReason = 'prix invalide'; continue; }
        const range = PRICE_RANGE[product.category];
        if (range && (price < range[0] || price > range[1])) {
            lastReason = `prix hors plage ${product.category} (${price})`;
            continue;
        }
        if (!['in_stock', 'out_of_stock', 'preorder'].includes(o.availability)) {
            lastReason = 'disponibilité inconnue';
            continue;
        }
        if (typeof o.stock !== 'boolean') { lastReason = 'stock non booléen'; continue; }
        let shipping = null;
        if (o.shipping != null) {
            shipping = Number(o.shipping);
            if (!Number.isFinite(shipping) || shipping < 0) { lastReason = 'frais de port invalides'; continue; }
        } else if (o.freeShipping === true) {
            shipping = 0;
        }
        if (!/^https?:\/\//i.test(String(page.finalUrl || ''))) { lastReason = 'URL invalide'; continue; }
        return {
            status: 'ok',
            offer: {
                name,
                price: round2(price),
                currency,
                availability: o.availability,
                stock: o.stock,
                shipping,
                condition: o.condition || 'unknown',
                seller: String(o.seller || '').trim()
            }
        };
    }
    return { status: 'rejected', reason: lastReason };
}

function offerSignature(o) {
    return [Number(o.price), o.stock ? 1 : 0, o.shipping == null ? '' : Number(o.shipping)].join('|');
}

function recomputeBest(product, ctx) {
    const list = Array.isArray(ctx.offers[product.id]) ? ctx.offers[product.id] : [];
    const inStock = list.filter(o => o && o.stock !== false && Number.isFinite(Number(o.price)) && Number(o.price) > 0);
    if (!inStock.length) return;
    inStock.sort((a, b) => offerTotal(a) - offerTotal(b));
    const best = inStock[0];
    const total = round2(offerTotal(best));
    product.price = total;
    product.priceUpdatedAt = ctx.stamp;
    product.priceSource = best.merchant;

    const hist = Array.isArray(ctx.history.products[product.id]) ? ctx.history.products[product.id] : [];
    const last = hist[hist.length - 1];
    const point = { date: ctx.stamp, price: total, merchant: best.merchant };
    const lastMs = last ? Date.now() - new Date(last.date).getTime() : Infinity;
    if (!last) {
        hist.push(point);
    } else if (last.price !== total || last.merchant !== best.merchant) {
        hist.push(point);
    } else if (lastMs > 24 * 60 * 60 * 1000) {
        hist.push(point); // un point par jour maximum quand le prix ne change pas
    } else if (lastMs < 30 * 60 * 1000) {
        hist[hist.length - 1] = point;
    }
    if (hist.length > 240) hist.splice(0, hist.length - 240);
    ctx.history.products[product.id] = hist;
}

function applyValidatedOffer(task, raw, ctx) {
    const { product, offer } = task;
    const before = offerSignature(offer);
    offer.price = raw.price;
    offer.stock = raw.stock === true;
    if (raw.shipping != null) {
        offer.shipping = raw.shipping;
        delete offer.shippingEstimated;
    } else if (raw.shipping === 0) {
        offer.shipping = 0;
        delete offer.shippingEstimated;
    }
    offer.updatedAt = ctx.stamp;
    const changed = offerSignature(offer) !== before;
    recomputeBest(product, ctx);
    return changed;
}

async function runLane(cfg, tasks, ctx) {
    const st = {
        merchant: cfg.name, domain: cfg.domain, total: tasks.length, ok: 0, updated: 0,
        unchanged: 0, rejected: 0, failed: 0, skipped: 0, paused: null, lastOkAt: null, lastError: ''
    };
    let nextAt = 0;
    let failures = 0;
    let deadlineNoted = false;

    for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        if (Date.now() >= ctx.deadline) {
            st.skipped += tasks.length - i;
            deadlineNoted = true;
            break;
        }
        const wait = nextAt - Date.now();
        if (wait > 0) await sleep(wait);
        if (Date.now() >= ctx.deadline) {
            st.skipped += tasks.length - i;
            deadlineNoted = true;
            break;
        }
        nextAt = Date.now() + ctx.gapMs;

        let page = null;
        let lastErr = '';
        for (let attempt = 0; attempt < 4; attempt++) {
            if (Date.now() >= ctx.deadline) { deadlineNoted = true; break; }
            try {
                page = await fetchPage(task.offer.url);
                const retryable = page.status === 429 || page.status === 503
                    || ((page.status === 403 || page.status === 407) && attempt === 0);
                if (retryable) {
                    const ra = Number(page.headers.get('retry-after'));
                    const delay = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 20000)
                        : (page.status === 403 || page.status === 407 ? 3000 : [2000, 4000, 8000, 16000][attempt]);
                    lastErr = `HTTP ${page.status}`;
                    page = null;
                    // Backoff : la prochaine requête de cette lane attend le délai demandé.
                    nextAt = Math.max(nextAt, Date.now() + delay);
                    await sleep(Math.min(delay, 16000));
                    continue;
                }
                break;
            } catch (error) {
                page = null;
                lastErr = error.name === 'AbortError' ? 'timeout 15 s' : error.message;
                break;
            }
        }
        if (!page) {
            if (deadlineNoted) { st.skipped += tasks.length - i; break; }
            st.failed++;
            st.lastError = lastErr || 'échec réseau';
            failures++;
            ctx.details.push({ merchant: cfg.name, productId: task.product.id, status: 'failed', reason: st.lastError });
            if (failures >= 4) { st.paused = st.lastError; break; }
            continue;
        }

        const httpBlocked = [403, 407, 429, 503].includes(page.status);
        const challenge = BLOCK_RE.test(page.text.slice(0, 12000));
        if (httpBlocked || challenge) {
            st.failed++;
            st.lastError = httpBlocked ? `HTTP ${page.status}` : 'page anti-robot';
            failures++;
            ctx.details.push({ merchant: cfg.name, productId: task.product.id, status: 'blocked', reason: st.lastError });
            // Un 403 isolé (offre expirée, page précise) ne doit pas arrêter toute la boutique :
            // on passe à l'offre suivante et on ne met la boutique en pause qu'après 3 blocages d'affilée.
            if (failures >= 3) { st.paused = st.lastError; break; }
            continue;
        }
        if (!page.ok) {
            st.failed++;
            st.lastError = `HTTP ${page.status}`;
            failures++;
            ctx.details.push({ merchant: cfg.name, productId: task.product.id, status: 'failed', reason: st.lastError });
            if (failures >= 4) { st.paused = st.lastError; break; }
            continue;
        }

        failures = 0;
        const raw = validateExtractedOffer(task.product, cfg, page);
        if (raw.status !== 'ok') {
            st.rejected++;
            ctx.details.push({ merchant: cfg.name, productId: task.product.id, status: 'rejected', reason: raw.reason });
            continue;
        }
        const changed = applyValidatedOffer(task, raw.offer, ctx);
        st.ok++;
        st[changed ? 'updated' : 'unchanged']++;
        st.lastOkAt = ctx.stamp;
        ctx.totals.offersUpdated++;
        if (changed) ctx.totals.offersChanged++;
        ctx.details.push({
            merchant: cfg.name, productId: task.product.id, status: 'ok',
            price: raw.offer.price, stock: raw.offer.stock, shipping: raw.offer.shipping,
            pagePrice: raw.offer.price, changed
        });
    }
    if (deadlineNoted) st.deadlineReached = true;
    return st;
}

function validateOutput(ctx) {
    const errors = [];
    const activeNames = new Set(ctx.merchants.map(m => m.name));
    for (const [id, list] of Object.entries(ctx.offers)) {
        if (!Array.isArray(list)) continue;
        if (!ctx.componentsById.has(id)) continue;
        for (const o of list) {
            if (!o || typeof o !== 'object' || !activeNames.has(o.merchant)) continue;
            if (!Number.isFinite(Number(o.price)) || Number(o.price) <= 0) errors.push(`${id}/${o.merchant} : prix invalide`);
            if (typeof o.stock !== 'boolean') errors.push(`${id}/${o.merchant} : stock non booléen`);
            if (!/^https?:\/\//i.test(String(o.url || ''))) errors.push(`${id}/${o.merchant} : URL invalide`);
            if (!o.updatedAt || Number.isNaN(Date.parse(o.updatedAt))) errors.push(`${id}/${o.merchant} : updatedAt invalide`);
            if (o.shipping != null && (!Number.isFinite(Number(o.shipping)) || Number(o.shipping) < 0)) errors.push(`${id}/${o.merchant} : port invalide`);
        }
    }
    for (const p of ctx.components) {
        if (p.priceUpdatedAt && Number.isNaN(Date.parse(p.priceUpdatedAt))) errors.push(`${p.id} : priceUpdatedAt invalide`);
        if (!Number.isFinite(Number(p.price)) || Number(p.price) <= 0) {
            // On ne bloque que les produits dont le prix a été recalculé par ce passage.
            if (ctx.touchedProducts.has(p.id)) errors.push(`${p.id} : prix produit invalide`);
        }
    }
    if (errors.length) throw new Error('Validation de sortie échouée : ' + errors.slice(0, 5).join(' ; ') + (errors.length > 5 ? ` (+${errors.length - 5})` : ''));
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const startedAt = Date.now();
    const stamp = new Date(startedAt).toISOString();
    const deadline = startedAt + opts.maxMinutes * 60 * 1000;

    const componentsData = await readJson(PATHS.components, null);
    if (!componentsData || !Array.isArray(componentsData.components)) {
        throw new Error(`components.json illisible ou sans liste "components" : ${PATHS.components}`);
    }
    const offersData = await readJson(PATHS.offers, { offers: {} });
    if (!offersData.offers || typeof offersData.offers !== 'object') offersData.offers = {};
    const historyData = await readJson(PATHS.history, { note: '', products: {} });
    if (!historyData.products || typeof historyData.products !== 'object') historyData.products = {};

    // Même assainissement que le relevé local : noms nettoyés, doublons fusionnés (même nom ou même URL d'offre).
    const cleanStats = sanitizeCatalog(componentsData, offersData.offers, historyData);
    if (cleanStats.removedComponents || cleanStats.renamed) {
        console.log(`Nettoyage catalogue : ${cleanStats.removedComponents} composant(s) retiré(s), ${cleanStats.mergedDuplicates || 0} doublon(s) fusionné(s), ${cleanStats.renamed} nom(s) corrigé(s).`);
    }

    const wanted = opts.merchantsArg
        ? opts.merchantsArg.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
        : [];
    const merchants = VALIDATED_MERCHANTS.filter(m => !wanted.length || wanted.includes(m.name.toLowerCase()));
    if (!merchants.length) {
        throw new Error('Aucun marchand valide. Choix : ' + VALIDATED_MERCHANTS.map(m => m.name).join(', '));
    }

    const components = componentsData.components.filter(c => c && typeof c.id === 'string' && typeof c.name === 'string');
    const componentsById = new Map(components.map(c => [c.id, c]));

    // Tâches : offres existantes des 3 marchands, les plus anciennes d'abord.
    const tasksByMerchant = new Map(merchants.map(m => [m.name, []]));
    for (const product of components) {
        if (opts.category && product.category !== opts.category) continue;
        const list = Array.isArray(offersData.offers[product.id]) ? offersData.offers[product.id] : [];
        for (const offer of list) {
            if (!offer || !tasksByMerchant.has(offer.merchant)) continue;
            if (!/^https?:\/\//i.test(String(offer.url || ''))) continue;
            tasksByMerchant.get(offer.merchant).push({ product, offer });
        }
    }
    for (const cfg of merchants) {
        const tasks = tasksByMerchant.get(cfg.name);
        tasks.sort((a, b) => {
            const ta = Date.parse(a.offer.updatedAt || 0) || 0;
            const tb = Date.parse(b.offer.updatedAt || 0) || 0;
            return ta - tb || a.product.id.localeCompare(b.product.id);
        });
        if (opts.limit && tasks.length > opts.limit) tasks.length = opts.limit;
        cfg.tasks = tasks;
    }

    const ctx = {
        opts, stamp, deadline, merchants,
        components, componentsById, offers: offersData.offers, history: historyData,
        details: [], touchedProducts: new Set(),
        totals: { tasks: 0, offersUpdated: 0, offersChanged: 0 }
    };
    for (const cfg of merchants) ctx.totals.tasks += cfg.tasks.length;

    console.log(`Relevé cloud JSON-LD : ${merchants.map(m => `${m.name} (${m.tasks.length})`).join(', ')}`);
    console.log(`Budget ${opts.maxMinutes} min, délai ${opts.gapMs} ms/domaine${opts.dryRun ? ', simulation (aucune écriture)' : ''}.`);

    const laneStats = await Promise.all(merchants.map(cfg => runLane(cfg, cfg.tasks, ctx)));
    for (const st of laneStats) {
        console.log(`  ${st.merchant.padEnd(10)} ok ${st.ok}/${st.total} · modifiées ${st.updated} · inchangées ${st.unchanged} · refusées ${st.rejected} · échecs ${st.failed} · non relues ${st.skipped}${st.paused ? ' · PAUSE : ' + st.paused : ''}`);
    }

    // Validation de sortie avant toute écriture.
    validateOutput(ctx);

    const finished = new Date().toISOString();
    const report = {
        checkedAt: finished,
        dryRun: !!opts.dryRun,
        merchants: laneStats,
        totals: ctx.totals,
        details: ctx.details
    };

    const totalOk = laneStats.reduce((n, s) => n + s.ok, 0);
    if (!opts.dryRun && totalOk > 0) {
        componentsData.updatedAt = stamp;
        offersData.updatedAt = stamp;
        historyData.note = historyData.note || "Historique du meilleur prix relevé automatiquement (prix + frais de port connus, un point par actualisation).";
        const stats = await readJson(PATHS.stats, {});
        const merchantSet = new Set();
        for (const list of Object.values(offersData.offers)) {
            if (!Array.isArray(list)) continue;
            for (const o of list) if (o && o.merchant) merchantSet.add(o.merchant);
        }
        const nextStats = {
            ...stats,
            updatedAt: stamp,
            components: componentsData.components.length,
            merchants: Math.max(Number(stats.merchants) || 0, merchantSet.size)
        };
        const health = await readJson(PATHS.health, { updatedAt: stamp, merchants: {} });
        health.cloud = {
            updatedAt: stamp,
            merchants: Object.fromEntries(laneStats.map(s => [s.merchant, {
                ok: s.ok, total: s.total, updated: s.updated, rejected: s.rejected,
                failed: s.failed, skipped: s.skipped, paused: s.paused, lastOkAt: s.lastOkAt
            }]))
        };
        await writeJson(PATHS.components, componentsData);
        await writeJson(PATHS.offers, offersData);
        await writeJson(PATHS.history, historyData);
        await writeJson(PATHS.stats, nextStats);
        await writeJson(PATHS.health, health);
    } else if (!opts.dryRun) {
        console.log('Aucune offre valide mise à jour : fichiers de données laissés inchangés.');
    }

    await writeFile(opts.reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`Terminé en ${Math.round((Date.now() - startedAt) / 1000)} s : ${ctx.totals.offersUpdated} offre(s) relue(s), ${ctx.totals.offersChanged} modifiée(s). Rapport : ${opts.reportPath}`);
    if (ctx.totals.tasks === 0) console.log('Aucune offre ciblée (vérifier --category ou les données).');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    main().catch(error => {
        console.error('Erreur cloud-sync : ' + error.message);
        process.exitCode = 1;
    });
}
