/**
 * HelPConfig - Boutiques supplémentaires
 *
 * Chaque boutique expose une fonction `search(product)` qui renvoie des annonces
 * brutes { title, price, url, stock, image } lues sur la page de recherche publique.
 * Le filtrage (correspondance exacte du modèle, vendeurs directs, etc.) est fait
 * ensuite par scripts/update-prices.mjs.
 *
 * Certaines boutiques bloquent les requêtes fetch (403 anti-bot) mais répondent à
 * curl : on tente fetch d'abord, puis on bascule sur curl (présent sur Windows 10+,
 * Linux et macOS) si besoin. Aucune clé API n'est nécessaire.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
    'user-agent': UA,
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8'
};

function decodeEntities(text) {
    return String(text)
        .replace(/&nbsp;|&#160;|\u00a0/g, ' ')
        .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
        .replace(/&quot;|&#34;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#(\d+);/g, (_, n) => {
            const code = Number(n);
            return Number.isFinite(code) ? String.fromCharCode(code) : '';
        })
        .replace(/&euro;/g, '€')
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
        return '';
    }
}

function parsePrice(text) {
    let t = stripTags(text).replace(/€/g, ' ').replace(/[^\d.,\s]/g, '').trim().replace(/\s+/g, '');
    if (!t) return null;
    const lastComma = t.lastIndexOf(',');
    const lastDot = t.lastIndexOf('.');
    if (lastComma > lastDot) {
        // Format français / allemand : 1.149,00 ou 134,90
        t = t.replace(/\./g, '').replace(',', '.');
    } else {
        // Format anglais : 1,149.00 ou 134.90
        t = t.replace(/,/g, '');
    }
    const n = parseFloat(t);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function searchQuery(product) {
    return String((product && product.name) || '').replace(/[\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Signaux textuels de stock : une mention négative l'emporte, sinon il faut une mention positive
function stockFromText(text) {
    const t = String(text);
    if (/(rupture|épuisé|epuise|indisponible|non disponible|plus disponible|momentanément|momentanement|victime de son succ|sur commande|précommande|precommande|bientôt|bientot)/i.test(t)) return false;
    return /(en stock|1 seul\(e\) en stock|derniers? articles?|il ne reste plus que|plus que \d+ pi[eè]ces?)/i.test(t);
}

/**
 * Télécharge une page en HTML. Essaie fetch, puis curl si le site bloque (403, etc.).
 * Renvoie null en cas d'échec (jamais d'exception).
 */
async function fetchPage(url, options = {}) {
    const { postBody = null, forceCurl = false, extraHeaders = {} } = options;
    if (!forceCurl) {
        try {
            const init = {
                headers: {
                    ...HEADERS,
                    ...extraHeaders,
                    ...(postBody ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
                },
                redirect: 'follow',
                signal: AbortSignal.timeout(30000)
            };
            if (postBody) {
                init.method = 'POST';
                init.body = postBody;
            }
            const res = await fetch(url, init);
            if (res.ok) {
                const html = await res.text();
                if (html && html.length > 500) return { html, url: res.url || url };
            }
        } catch {
            // On bascule sur curl ci-dessous.
        }
    }
    return curlPageAsync(url, postBody, extraHeaders);
}

// curl en asynchrone (Bun.spawn) : nécessaire pour PcComponentes, qui refuse fetch (403) mais répond à curl.
export async function curlPageAsync(url, postBody = null, extraHeaders = {}) {
    try {
        const args = ['-s', '-L', '--compressed', '--max-time', '30', '-A', UA,
            '-H', 'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            '-H', 'Accept-Language: fr-FR,fr;q=0.9,en;q=0.8',
            '-H', 'Upgrade-Insecure-Requests: 1',
            '-H', 'Sec-Fetch-Dest: document',
            '-H', 'Sec-Fetch-Mode: navigate',
            '-H', 'Sec-Fetch-Site: none',
            '-w', '\n__RX_STATUS__%{http_code}'];
        for (const [name, value] of Object.entries(extraHeaders)) args.push('-H', `${name}: ${value}`);
        if (postBody) {
            args.push('-X', 'POST', '-H', 'Content-Type: application/x-www-form-urlencoded', '--data-raw', postBody);
        }
        args.push(url);
        const proc = Bun.spawn([Bun.which('curl') || 'curl', ...args], { stdout: 'pipe', stderr: 'ignore' });
        const out = await new Response(proc.stdout).text();
        const code = await proc.exited;
        if (code !== 0 || !out) return null;
        const idx = out.lastIndexOf('__RX_STATUS__');
        if (idx === -1) return null;
        const status = Number(out.slice(idx + '__RX_STATUS__'.length).trim());
        if (status < 200 || status >= 300) return null;
        const html = out.slice(0, idx);
        return html && html.length > 500 ? { html, url } : null;
    } catch {
        return null;
    }
}

/* ============================================================
   Grosbill (grosbill.com)
   ============================================================ */

async function grosbillSearch(product) {
    const base = 'https://www.grosbill.com';
    const page = await fetchPage(`${base}/recherche?q=${encodeURIComponent(searchQuery(product))}`);
    if (!page) return [];
    const out = [];
    const chunks = page.html.split(/(?=<article\b[^>]*class="[^"]*product-row)/i).slice(1);
    for (const raw of chunks) {
        const block = raw.slice(0, 6000);
        const priceAttr = block.match(/^<article\b[^>]*data-price="([\d.]+)"/);
        const priceZone = block.match(/class="price-zone"[^>]*data-price="([\d.]+)"/);
        const price = parsePrice((priceAttr && priceAttr[1]) || (priceZone && priceZone[1]) || '');
        if (!price) continue;
        const link = block.match(/<a\b[^>]*href="([^"]+)"[^>]*class="p-name"[^>]*>([\s\S]*?)<\/a>/)
            || block.match(/<a\b[^>]*class="p-name"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!link) continue;
        const img = block.match(/<img[^>]+src="([^"]+)"/);
        // Statut Grosbill : dw-in / dw-low = disponible, dw-out = rupture
        const dwCls = (block.match(/class="[^"]*\bdw-status\b[^"]*"/) || [''])[0];
        const stock = dwCls ? /\bdw-(in|low)\b/.test(dwCls) : stockFromText(stripTags(block));
        out.push({
            title: stripTags(link[2]),
            price,
            url: absUrl(base, link[1]),
            stock,
            image: img ? absUrl(base, img[1]) : null
        });
    }
    return out;
}

/* ============================================================
   1FODiscount (1fodiscount.com) - recherche en POST sur /search/
   ============================================================ */

function parseF1odPrice(text) {
    // Exemple : "159<span class='_decimal'>,92 &euro;</span>" ou "-"
    const m = String(text).match(/^\s*(\d[\d\s]*)\s*(?:<span[^>]*_decimal[^>]*>\s*([,.]\s*\d{1,2})?[^<]*<\/span>)?/i);
    if (!m) return null;
    const whole = m[1].replace(/\s/g, '');
    const dec = m[2] ? m[2].replace(/[^\d]/g, '').padEnd(2, '0').slice(0, 2) : '00';
    const n = Number(`${whole}.${dec}`);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function f1odParse(html, base) {
    const out = [];
    // Tuile externe uniquement (" productTile " ou " productTile highlighted "),
    // pas les sous-blocs productTileQuality / productTileImageContainer / etc.
    const starts = [...html.matchAll(/<div\s+class="\s*productTile(?:\s+[^"]*)?\s*"\s*>/g)].map(m => m.index);
    for (let i = 0; i < starts.length; i++) {
        const block = html.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : starts[i] + 18000);
        const link = block.match(/<a\b[^>]*class='title'[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
            || block.match(/<a\b[^>]*href="([^"]+)"[^>]*class='title'[^>]*>([\s\S]*?)<\/a>/);
        const priceM = block.match(/class='product-tile_buybox_offers_offer_price'>([\s\S]*?)<\/div>/);
        if (!link || !priceM) continue;
        const price = parseF1odPrice(priceM[1]);
        if (!price) continue;
        const title = stripTags(link[2]) || stripTags((link[0].match(/title='voir le produit ([^']+)'/) || [])[1] || '');
        if (!title) continue;
        const img = block.match(/src["']?=\s*["'](\/ressources\/site\/img\/product\/[^"']+)["']/i)
            || block.match(/data-background=["']([^"']+)["']/i);
        // 1FODiscount : classe product-tile_stock -inStock ou -rupture
        const stockCls = (block.match(/class=['"][^'"]*\bproduct-tile_stock\b[^'"]*['"]/) || [''])[0];
        const stock = /-inStock\b/.test(stockCls) && !/-rupture\b/.test(stockCls);
        out.push({
            title,
            price,
            url: absUrl(base, link[1]),
            stock,
            image: img ? absUrl(base, img[1]) : null
        });
    }
    return out;
}

function f1odQueries(product) {
    const full = searchQuery(product);
    const simple = full
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\b(geforce|radeon|nvidia|amd|intel|core)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const noCap = simple
        .replace(/\b\d+\s*(?:go|to|gb|tb|w)\b/gi, ' ')
        .replace(/\b80\+\s*(?:gold|bronze|silver|platinum|titanium)\b/gi, ' ')
        .replace(/\b(blanc|noir|white|black)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const tokens = noCap.split(' ').filter(Boolean);
    let core = '';
    let modelOnly = '';
    const digitIdx = tokens
        .map((t, i) => (/^[a-z0-9-]*\d[a-z0-9-]*$/i.test(t) && t.length >= 3 ? i : -1))
        .filter(i => i >= 0);
    if (digitIdx.length) {
        const best = [...digitIdx].sort((a, b) => tokens[b].length - tokens[a].length)[0];
        modelOnly = tokens[best];
        core = tokens.slice(Math.max(0, best - 1), best + 3).join(' ');
    }
    return [...new Set([full, noCap, core, modelOnly].filter(Boolean))];
}

async function f1odSearch(product) {
    const base = 'https://www.1fodiscount.com';
    // La recherche 1FODiscount exige tous les mots : on essaie aussi des requêtes plus courtes.
    for (const q of f1odQueries(product)) {
        const page = await fetchPage(base + '/search/', { postBody: 'terms=' + encodeURIComponent(q) });
        if (!page) continue;
        const out = f1odParse(page.html, base);
        if (out.length) return out;
    }
    return [];
}

/* ============================================================
   Caseking (caseking.de) - recherche en anglais, prix en EUR
   ============================================================ */

async function casekingSearch(product) {
    const base = 'https://www.caseking.de';
    const page = await fetchPage(`${base}/search?sSearch=${encodeURIComponent(searchQuery(product))}`);
    if (!page) return [];
    const out = [];
    const re = /data-tracking-product-tile="([^"]+)"/g;
    let m;
    const matches = [];
    while ((m = re.exec(page.html))) matches.push({ index: m.index, raw: m[1] });
    for (let i = 0; i < matches.length; i++) {
        const cur = matches[i];
        const block = page.html.slice(cur.index, i + 1 < matches.length ? matches[i + 1].index : cur.index + 30000);
        let data;
        try {
            data = JSON.parse(decodeEntities(cur.raw));
        } catch {
            continue;
        }
        // Les tuiles de recherche Caseking affichent le prix hors TVA ; la fiche produit affiche le prix TTC
        // (TVA allemande 19 %). On convertit pour que le prix enregistré soit le prix payé.
        const price = Math.round(Number(data.price) * 1.19 * 100) / 100;
        if (!Number.isFinite(price) || price <= 0) continue;
        const title = String(data.item_name || '').replace(/\s+/g, ' ').trim();
        if (/\bB-Ware\b/i.test(title)) continue; // produits reconditionnés / ouverts
        const link = block.match(new RegExp(`href="([^"]+\\/${String(data.item_id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.html)"`))
            || block.match(/href="([^"]+\.html)"/);
        const img = block.match(/https:\/\/www\.caseking\.de\/dw\/image\/v2\/[^"'\s]+?\.(?:jpg|jpeg|png|webp)/i);
        out.push({
            title,
            price: Math.round(price * 100) / 100,
            url: link ? absUrl(base, link[1]) : absUrl(base, '/search?sSearch=' + encodeURIComponent(searchQuery(product))),
            // Caseking : in_stock = en stock ; preorder et autres statuts = indisponible
            stock: /^in_stock$/i.test(String(data.stock_status || '')),
            image: img ? img[0] : null
        });
    }
    return out;
}

/* ============================================================
   Alternate (alternate.fr)
   ============================================================ */

async function alternateSearch(product) {
    const base = 'https://www.alternate.fr';
    const page = await fetchPage(`${base}/listing.xhtml?q=${encodeURIComponent(searchQuery(product))}`);
    if (!page) return [];
    const out = [];
    const chunks = page.html.split(/(?=<a\b[^>]*class="[^"]*productBox)/i).slice(1);
    for (const raw of chunks) {
        const block = raw.slice(0, 12000);
        const openTag = block.slice(0, block.indexOf('>') + 1);
        const hrefM = openTag.match(/href="([^"]+)"/);
        const titleM = block.match(/<div class="product-name[^"]*">([\s\S]*?)<\/div>/);
        const priceM = block.match(/<span class="price[^"]*">\s*(?:€\s*)?([\d\s.,]+)\s*€?/);
        if (!hrefM || !titleM || !priceM) continue;
        const price = parsePrice(priceM[1]);
        if (!price) continue;
        const img = block.match(/<img[^>]+src="([^"]+)"/);
        // Alternate : colonne « delivery-info » = « En stock » ou « Momentanément indisponible »
        const diM = block.match(/class="col-auto delivery-info[^"]*">([\s\S]*?)<\/div>/);
        const diTxt = diM ? stripTags(diM[1]) : '';
        const stock = /\ben stock\b/i.test(diTxt) && !/(indisponible|rupture|épuisé|epuise|momentanément|momentanement|bientôt|bientot|précommande|precommande)/i.test(diTxt);
        out.push({
            title: stripTags(titleM[1]),
            price,
            url: absUrl(base, hrefM[1]),
            stock,
            image: img ? absUrl(base, img[1]) : null
        });
    }
    return out;
}

/* ============================================================
   Cybertek (cybertek.fr)
   ============================================================ */

async function cybertekSearch(product) {
    const base = 'https://www.cybertek.fr';
    const page = await fetchPage(`${base}/boutique/produit.aspx?q=${encodeURIComponent(searchQuery(product))}`);
    if (!page) return [];
    const out = [];
    const chunks = page.html.split(/<article\b[^>]*class="[^"]*card[^"]*"[^>]*>/i).slice(1);
    for (const raw of chunks) {
        const block = raw.slice(0, 5000);
        const link = block.match(/<a class="card-name" href="([^"]+)">([\s\S]*?)<\/a>/);
        const priceM = block.match(/<div class="card-price" data-price="([\d.]+)">/);
        if (!link || !priceM) continue;
        const price = parsePrice(priceM[1]);
        if (!price) continue;
        const img = block.match(/<div class="card-img">[\s\S]{0,600}?<img[^>]+src="([^"]+)"/);
        // Cybertek : statut web <span class="omni-status in|out">En stock|Rupture</span> (le retrait magasin ne compte pas)
        const omniM = block.match(/<span class="omni-status[^"]*">([\s\S]*?)<\/span>/);
        const stock = omniM
            ? /\ben stock\b/i.test(stripTags(omniM[1]))
            : (/\bWeb\s+En stock\b/i.test(stripTags(block)) && !/\bWeb\s+Rupture\b/i.test(stripTags(block)));
        out.push({
            title: stripTags(link[2]),
            price,
            url: absUrl(base, link[1]),
            stock,
            image: img ? absUrl(base, img[1]) : null
        });
    }
    return out;
}

/* ============================================================
   Reichelt (reichelt.com/fr/fr) - version française, prix en EUR
   ============================================================ */

function reicheltParse(html, base) {
    const out = [];
    const chunks = html.split(/<div[^>]*class="[^"]*\bal_gallery_article\b[^"]*"[^>]*>/i).slice(1);
    for (const raw of chunks) {
        const block = raw.slice(0, 22000);
        const titleM = block.match(/<meta\s+itemprop="name"\s+content="([^"]+)"/i);
        const priceM = block.match(/<meta\s+itemprop="price"\s+content="([\d.]+)"/i);
        const linkM = block.match(/<a[^>]*class="al_artinfo_link"[^>]*href="([^"]+)"/i)
            || block.match(/href="(https:\/\/www\.reichelt\.com\/[^"]*\/shop\/produit\/[^"]+)"/i);
        if (!titleM || !priceM || !linkM) continue;
        const price = parsePrice(priceM[1]);
        if (!price) continue;
        const title = decodeEntities(titleM[1]).replace(/\s+/g, ' ').trim();
        if (!title) continue;
        const imgM = block.match(/<img[^>]*itemprop="image"[^>]*src="([^"]+)"/i)
            || block.match(/<img[^>]*src="([^"]+)"[^>]*itemprop="image"/i);
        const availM = block.match(/<a[^>]*class="availability[^"]*"[^>]*>([\s\S]{0,220}?)<\/a>/i);
        const availText = availM ? stripTags(availM[1]) : '';
        const stock = availM
            ? /(disponible|stock|livraison|ouvrables)/i.test(availText) && !/(épuisé|epuise|indisponible|disponibilité|sur commande|rupture|non disponible|bientôt|bientot)/i.test(availText)
            : false;
        out.push({
            title,
            price,
            url: absUrl(base, linkM[1]),
            stock,
            image: imgM ? absUrl(base, imgM[1]) : null
        });
    }
    return out;
}

async function reicheltSearch(product) {
    const base = 'https://www.reichelt.com';
    const full = searchQuery(product);
    // Reichelt trouve mal les requêtes très longues : on retire les parenthèses et les mots génériques.
    const simple = full
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\b(geforce|radeon|nvidia|amd|intel|core)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    // Reichelt exige que chaque mot de la requête soit dans le titre : on essaie aussi des requêtes plus courtes.
    const noCap = simple
        .replace(/\b\d+\s*(?:go|to|gb|tb|w)\b/gi, ' ')
        .replace(/\b80\+\s*(?:gold|bronze|silver|platinum|titanium)\b/gi, ' ')
        .replace(/\b(blanc|noir|white|black)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const tokens = noCap.split(' ').filter(Boolean);
    let core = '';
    let modelOnly = '';
    const digitIdx = tokens
        .map((t, i) => (/^[a-z0-9-]*\d[a-z0-9-]*$/i.test(t) && t.length >= 3 ? i : -1))
        .filter(i => i >= 0);
    if (digitIdx.length) {
        const best = [...digitIdx].sort((a, b) => tokens[b].length - tokens[a].length)[0];
        modelOnly = tokens[best];
        core = tokens.slice(Math.max(0, best - 1), best + 3).join(' ');
    }
    const queries = [...new Set([simple, full, noCap, core, modelOnly].filter(Boolean))];
    for (const q of queries) {
        const page = await fetchPage(base + '/fr/fr/shop/recherche/' + encodeURIComponent(q) + '?search=' + encodeURIComponent(q));
        if (!page) continue;
        const out = reicheltParse(page.html, base);
        if (out.length) return out;
    }
    return [];
}

/* ============================================================
   Filtre commun marketplaces : un kit RAM (2×8, 2×16…) doit
   être annoncé comme tel dans le titre.
   ============================================================ */

function kitInfoOk(product, title) {
    if (!product || product.category !== 'ram' || Number(product.modules) < 2) return true;
    const per = Math.round(Number(product.capacityGo) / Number(product.modules));
    const t = String(title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/×/g, 'x').replace(/\s+/g, ' ');
    if (/\b(module simple|single module|sans kit)\b/.test(t)) return false;
    const re = new RegExp(`(?:^|[^0-9])${Number(product.modules)}\\s*x\\s*${per}(?:[^0-9]|$)`);
    return re.test(t);
}

// Une annonce marketplace ne doit pas lister plusieurs modèles/fréquences différents
// (sinon le prix affiché est celui de la variante la moins chère, pas du composant voulu).
const MODEL_SUFFIXES = new Set(['f', 'k', 'kf', 'ks', 'x', 'x3d', 'xt', 'xtx', 't', 'te', 'g', 'ge', 'gt', 'h', 'hf', 'hx', 'u', 'g1', 'g4', 'g7', 'e', 'q', 'qm', 'hq', 'y', 'm', 'ti', 'super', 'oc']);
const SOCKET_NUMS = new Set(['1700', '1851', '1200', '1151', '1150', '1155', '2011', '2066', '4677', '752', '771']);
const RAM_FREQS = ['2133', '2400', '2666', '2800', '3000', '3200', '3600', '3733', '3800', '4000', '4266', '4400', '4600', '4800', '5000', '5200', '5600', '5800', '6000', '6200', '6400', '6600', '6800', '7000', '7200', '7600', '7800', '8000'];

export function variantInfoOk(product, title) {
    if (!product || !title) return true;
    const category = product.category;
    if (category !== 'cpu' && category !== 'gpu' && category !== 'ram') return true;
    const t = String(title).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/×/g, 'x');

    if (category === 'ram') {
        const speed = Number(product.speedMhz || 0);
        if (!speed) return true;
        for (const f of RAM_FREQS) {
            if (Number(f) === speed) continue;
            if (new RegExp(`(?:^|[^0-9])${f}(?:[^0-9]|$)`).test(t)) return false;
        }
        return true;
    }

    const name = String(product.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const family = new Set();
    for (const m of name.matchAll(/(?:^|[^0-9])(\d{3,5})[a-z0-9]*/g)) family.add(m[1]);
    for (const m of t.matchAll(/(?:^|[^a-z0-9])(\d{3,5})([a-z]{0,4})(?![a-z0-9])/g)) {
        const num = m[1];
        const suffix = m[2] || '';
        if (!suffix && num.length === 3) continue;
        if (suffix && !MODEL_SUFFIXES.has(suffix)) continue;
        if (family.has(num)) continue;
        if (SOCKET_NUMS.has(num)) continue;
        return false;
    }
    return true;
}

function marketTitleOk(product, title) {
    return kitInfoOk(product, title) && variantInfoOk(product, title);
}

/* ============================================================
   Amazon (amazon.fr, amazon.de, amazon.es, amazon.it)
   Recherche mobile publique (/gp/aw/s) : prix et, sur les sites
   étrangers, frais de livraison vers la France (Amazon détecte
   l'adresse française depuis la France). Fiche mobile /gp/aw/d/ASIN
   pour le vendeur, le stock et le port.
   ============================================================ */

function parseAmazonPrice(text) {
    const raw = String(text).replace(/[\u00a0\u202f]/g, ' ').trim();
    const m = raw.match(/€\s*([\d\s.,]+)/) || raw.match(/(\d[\d\s.,]*)\s*€/);
    if (!m) return null;
    let t = m[1].replace(/\s/g, '');
    if (t.includes(',') && t.includes('.')) {
        if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.');
        else t = t.replace(/,/g, '');
    } else if (t.includes(',')) {
        t = t.replace(',', '.');
    }
    const n = parseFloat(t);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const AMAZON_STOCK_OUT_RE = /(?:Actuellement indisponible|Temporairement en rupture|Aucun vendeur ne propose|Non disponible|Currently unavailable|Temporarily out of stock|Out of stock|Derzeit nicht verfügbar|Nicht auf Lager|Momentáneamente sin stock|No disponible|Agotado|Attualmente non disponibile|Non disponibile)/i;
const AMAZON_FOREIGN_DELIVERY_RE = /€\s*([\d.,]+)\s*(?:delivery|Lieferung|livraison|entrega|env[ií]o|spedizione)\b/i;
const AMAZON_FOREIGN_FREE_RE = /(?:FREE|GRATIS|GRATUITE|GRATUITA)\s+(?:delivery|Lieferung|livraison|entrega|env[ií]o|spedizione)\b/i;
const AMAZON_FOREIGN_NO_FR_RE = /(?:does not deliver|not delivered|cannot be (?:delivered|shipped)|nicht an (?:Ihre|die) ausgewählte Lieferadresse|no se puede enviar|non livrable|non può essere spedito)/i;
const AMAZON_FOREIGN_ADDRESS_RE = /Deliver to France|Liefern nach Frankreich|Enviar a Francia|Livrer en France|Spedire in Francia/i;

function amazonSearchFactory(base, foreign = false) {
    return async function amazonSearch(product) {
        const page = await fetchPage(`${base}/gp/aw/s?k=${encodeURIComponent(searchQuery(product))}`);
        if (!page) return [];
        const out = [];
        const seen = new Set();
        const chunks = page.html.split('data-asin="').slice(1);
        for (const raw of chunks) {
            const asin = raw.slice(0, 10);
            if (!/^[A-Z0-9]{10}$/.test(asin) || seen.has(asin)) continue;
            if (!/data-component-type="s-search-result"/.test(raw.slice(0, 700))) continue;
            const block = raw.slice(0, 20000);
            const h2 = block.match(/<h2[^>]*aria-label="([^"]+)"/i) || block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
            if (!h2) continue;
            const title = (h2[1].includes('<') ? stripTags(h2[1]) : decodeEntities(h2[1])).replace(/\s+/g, ' ').trim();
            if (!title) continue;
            if (!marketTitleOk(product, title)) continue;
            let price = null;
            const off = block.match(/<span class="a-offscreen">\s*([^<]+?)\s*<\/span>/i);
            if (off) price = parseAmazonPrice(off[1]);
            if (!price) {
                const whole = block.match(/<span class="a-price-whole">\s*([\d\s\u00a0\u202f.,]+)/i);
                const frac = block.match(/<span class="a-price-fraction">\s*(\d{1,2})/i);
                if (whole) price = parseAmazonPrice(`€ ${whole[1].trim().replace(/[.,]$/, '')}${frac ? '.' + frac[1].padStart(2, '0') : ''}`);
            }
            if (!price) continue;
            const img = block.match(/<img[^>]+src="([^"]+)"/i);
            const text = stripTags(block);
            let shipping;
            if (foreign) {
                if (AMAZON_FOREIGN_NO_FR_RE.test(text)) continue; // ne livre pas en France
                if (AMAZON_FOREIGN_FREE_RE.test(text)) shipping = 0;
                else {
                    const fee = text.match(AMAZON_FOREIGN_DELIVERY_RE);
                    if (fee) shipping = parsePrice('€ ' + fee[1]);
                }
            } else {
                shipping = /Livraison GRATUITE/i.test(text) ? 0 : undefined;
            }
            seen.add(asin);
            out.push({
                title,
                price,
                url: `${base}/dp/${asin}`,
                asin,
                stock: !AMAZON_STOCK_OUT_RE.test(text),
                image: img ? absUrl(base, img[1]) : null,
                shipping
            });
        }
        return out;
    };
}

// Fiche mobile d'un site Amazon étranger : prix, vendeur, stock et frais de port vers la France.
export function parseAmazonForeignOffer(html) {
    const text = String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;|\u00a0/g, ' ').replace(/\s+/g, ' ');
    if (AMAZON_FOREIGN_NO_FR_RE.test(text)) return null;
    const addr = text.search(AMAZON_FOREIGN_ADDRESS_RE);
    if (addr < 0) return null; // livraison en France non proposée sur cette fiche
    let price = null;
    const pm = html.match(/"mobile_buybox_group_1"\s*:\s*\[\s*\{[^}]*?"priceAmount"\s*:\s*([\d.]+)/) || html.match(/"priceAmount"\s*:\s*([\d.]+)/);
    if (pm) price = Math.round(Number(pm[1]) * 100) / 100;
    if (!price) {
        const zone = text.slice(Math.max(0, addr - 260), addr + 10);
        const m = zone.match(/€\s*([\d.,]+)/);
        if (m) price = parsePrice('€ ' + m[1]);
    }
    if (!price || !Number.isFinite(price) || price <= 0) return null;
    // Frais de livraison vers la France : « €6.38 delivery … Deliver to France », « FREE delivery … Deliver to France »…
    let shipping;
    let found = false;
    let buybox = '';
    const feeRe = /(?:€\s*([\d.,]+)\s*(?:delivery|Lieferung|livraison|entrega|env[ií]o|spedizione)\b|((?:FREE|GRATIS|GRATUITE|GRATUITA)\s+(?:delivery|Lieferung|livraison|entrega|env[ií]o|spedizione)\b))/gi;
    for (const m of text.matchAll(feeRe)) {
        const win = text.slice(m.index, m.index + 240);
        if (AMAZON_FOREIGN_ADDRESS_RE.test(win)) {
            found = true;
            shipping = m[1] != null ? parsePrice('€ ' + m[1]) : 0;
            buybox = text.slice(Math.max(0, m.index - 120), m.index + 260);
            break;
        }
    }
    if (!found) {
        const addrFirst = new RegExp(AMAZON_FOREIGN_ADDRESS_RE.source + '[\\s\\S]{0,160}?' + feeRe.source, 'i');
        const m = text.match(addrFirst);
        if (m) {
            found = true;
            shipping = m[1] != null ? parsePrice('€ ' + m[1]) : 0;
            buybox = text.slice(Math.max(0, m.index - 120), m.index + 1400);
        }
    }
    if (!buybox) buybox = text.slice(Math.max(0, addr - 120), addr + 1300);
    const out = { price };
    if (shipping != null && Number.isFinite(shipping)) out.shipping = Math.round(shipping * 100) / 100;
    // Vendeur : bloc « Shipper / Seller » ou « Sold by » / « Venduto da » / « Vendido por » / « Verkauf durch »…
    let seller = '';
    const sm = html.match(/offer-display-attribute-name="mobile-merchant-info"[^>]*>[\s\S]{0,500}?offer-display-feature-text-message">([\s\S]{1,90}?)<\/span>/);
    if (sm) seller = stripTags(sm[1]);
    if (!seller) {
        const labelsRe = /(?:Shipper \/ Seller|Sold by|Verkauf durch|Venduto da|Vendido por|Vendu par|Verkäufer|Verkäuferinformationen)\s+/gi;
        const stopRe = /\s+(?:Shipper \/ Seller|Sold by|Returns|Returnable|Return policy|Payment|Secure|Add to|Dispatches from|Ships from|Verkauf durch|Venduto da|Vendido por|Vendu par|Versand durch|Spedito da|Enviado por|Expédié par|Garantie|Warranty|Disponible|Auf Lager)/i;
        for (const src of [buybox, text]) {
            for (const lm of src.matchAll(labelsRe)) {
                let chunk = src.slice(lm.index + lm[0].length, lm.index + lm[0].length + 100);
                const cut = chunk.search(stopRe);
                if (cut > 0) chunk = chunk.slice(0, cut);
                let name = chunk.replace(/\s+/g, ' ').trim();
                const dup = name.match(/^(.+?)\s+\1$/);
                if (dup) name = dup[1];
                if (name && name.length <= 60 && /^[A-Za-z0-9\u00c0-\u00ff]/.test(name)) { seller = name; break; }
            }
            if (seller) break;
        }
    }
    seller = seller.replace(/\s+/g, ' ').trim();
    const dupSeller = seller.match(/^(.+?)\s+\1$/);
    if (dupSeller) seller = dupSeller[1];
    if (seller && seller.length <= 80) out.seller = seller;
    // Stock : bloc achat (autour de la livraison), sinon autour de l'adresse
    if (/(?:Currently unavailable|Temporarily out of stock|Out of stock|Derzeit nicht verfügbar|Nicht auf Lager|Momentáneamente sin stock|Agotado|Attualmente non disponibile)/i.test(buybox)) out.stock = false;
    else if (/(?:In stock|Only \d+ left in stock|Auf Lager|En stock|En existencia|Disponibile)/i.test(buybox)) out.stock = true;
    return out;
}

function amazonForeignEnrichFactory(base) {
    return async function amazonForeignEnrich(product, cand) {
        if (!cand.asin) return {};
        const page = await fetchPage(`${base}/gp/aw/d/${cand.asin}`);
        if (!page) return null;
        const parsed = parseAmazonForeignOffer(page.html);
        if (!parsed || !parsed.price) return null;
        const out = { url: `${base}/dp/${cand.asin}`, price: parsed.price };
        if (parsed.seller) out.seller = parsed.seller;
        if (parsed.shipping != null) out.shipping = parsed.shipping;
        if (parsed.stock === false) out.stock = false;
        else if (parsed.stock === true) out.stock = true;
        return out;
    };
}

async function amazonEnrich(product, cand) {
    if (!cand.asin) return {};
    const base = 'https://www.amazon.fr';
    const page = await fetchPage(`${base}/dp/${cand.asin}`);
    if (!page) return {};
    const html = page.html;
    if (html.length < 20000 && /awsWaf|Toutes nos excuses|api-services-support@amazon/i.test(html)) return {};
    const out = { url: `${base}/dp/${cand.asin}` };

    const titleM = html.match(/<span[^>]*id="productTitle"[^>]*>([\s\S]*?)<\/span>/i);
    if (titleM) {
        const title = stripTags(titleM[1]);
        if (title) {
            if (!marketTitleOk(product, title)) return null;
            out.title = title;
        }
    }

    let price = null;
    const acc = html.match(/id="apex-pricetopay-accessibility-label"[^>]*>\s*([^<]+?)\s*</i);
    if (acc) price = parseAmazonPrice(acc[1]);
    if (!price) {
        const zone = html.match(/id="corePriceDisplay_desktop_feature_div"[\s\S]{0,9000}/i) || html.match(/id="apex_desktop"[\s\S]{0,9000}/i);
        if (zone) price = parseAmazonPrice(zone[0]);
    }
    if (price) out.price = price;

    let seller = '';
    const selM = html.match(/id=['"]sellerProfileTriggerId['"][^>]*>([\s\S]*?)<\/a>/i);
    if (selM) seller = stripTags(selM[1]);
    if (!seller) {
        const m2 = html.match(/(?:Vendu par|Expéditeur \/ Vendeur)[\s\S]{0,250}?<a[^>]*>([\s\S]{2,80}?)<\/a>/i);
        if (m2) seller = stripTags(m2[1]);
    }
    if (!seller && /Vendu par\s*(?:<[^>]+>\s*)*Amazon/i.test(html)) seller = 'Amazon';
    seller = seller.replace(/\s+/g, ' ').trim();
    if (seller && seller.length <= 80) out.seller = seller;

    let shipping = null;
    const delM = html.match(/id="deliveryBlockMessage"[\s\S]{0,4000}/i) || html.match(/id="mir-layout-DELIVERY_BLOCK"[\s\S]{0,4000}/i);
    if (delM) {
        const delText = stripTags(delM[0].slice(0, 2500));
        if (/Livraison\s+(?:GRATUITE|gratuite)/i.test(delText)) shipping = 0;
        else {
            const feeM = delText.match(/Livraison\s+à\s*(?:partir de\s*)?([\d\s\u00a0.,]+)\s*€/i);
            if (feeM) shipping = parsePrice(feeM[1] + ' €');
        }
    }
    if (shipping == null && cand.shipping != null) shipping = cand.shipping;
    if (shipping != null) out.shipping = Math.round(shipping * 100) / 100;

    const availM = html.match(/id="availability"[\s\S]{0,1500}/i);
    if (availM) {
        const av = stripTags(availM[0].slice(0, 600));
        if (/indisponible|rupture|plus disponible|temporairement/i.test(av) && !/en stock/i.test(av)) out.stock = false;
        else if (/en stock|il ne reste plus que/i.test(av)) out.stock = true;
    }
    return out;
}

/* ============================================================
   PcComponentes (pccomponentes.fr)
   Recherche en curl (fetch est refusé en 403) : le JSON-LD de la
   page donne le prix et le stock. La fiche produit (JSON-LD Product
   ou ProductGroup) donne le vendeur et les frais de port vers la France.
   ============================================================ */

const PCC_HEADERS = {
    'upgrade-insecure-requests': '1',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'none'
};

function samePccUrl(a, b) {
    try {
        return new URL(a).pathname.replace(/\/+$/, '') === new URL(b).pathname.replace(/\/+$/, '');
    } catch {
        return false;
    }
}

function pccOfferInfo(offer) {
    if (!offer) return null;
    const price = Number(offer.price);
    if (!Number.isFinite(price) || price <= 0) return null;
    const seller = (offer.seller && offer.seller.name) || (offer.offeredBy && offer.offeredBy.name) || '';
    let stock = null;
    const av = String(offer.availability || '');
    if (/InStock|OnlineOnly|LimitedAvailability|InStore/i.test(av)) stock = true;
    else if (/OutOfStock|SoldOut|Discontinued|PreOrder|BackOrder/i.test(av)) stock = false;
    const details = Array.isArray(offer.shippingDetails) ? offer.shippingDetails : (offer.shippingDetails ? [offer.shippingDetails] : []);
    let shipping;
    let noFrShipping = false;
    if (details.length) {
        let frFound = false;
        for (const d of details) {
            const dest = d && d.shippingDestination ? String(d.shippingDestination.addressCountry || '').toUpperCase() : '';
            if (dest && dest !== 'FR') continue;
            const val = d && d.shippingRate ? Number(d.shippingRate.value) : NaN;
            if (Number.isFinite(val) && val >= 0) {
                shipping = shipping == null ? Math.round(val * 100) / 100 : Math.min(shipping, Math.round(val * 100) / 100);
                frFound = true;
            }
        }
        if (!frFound) noFrShipping = true;
    }
    return { price: Math.round(price * 100) / 100, seller: String(seller).trim(), stock, shipping, noFrShipping };
}

// Lit une fiche PcComponentes (Product ou ProductGroup avec variantes) et renvoie l'offre de la variante demandée.
export function parsePcComponentesOffer(html, pageUrl = '') {
    const entries = [];
    for (const m of String(html).matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
        let parsed;
        try { parsed = JSON.parse(m[1]); } catch { continue; }
        for (const node of Array.isArray(parsed) ? parsed : [parsed]) {
            if (!node) continue;
            if (node['@type'] === 'Product' && node.offers) {
                for (const offer of Array.isArray(node.offers) ? node.offers : [node.offers]) entries.push({ offer, title: node.name || '' });
            } else if (node['@type'] === 'ProductGroup' && Array.isArray(node.hasVariant)) {
                for (const variant of node.hasVariant) {
                    if (!variant || !variant.offers) continue;
                    for (const offer of Array.isArray(variant.offers) ? variant.offers : [variant.offers]) entries.push({ offer, title: variant.name || node.name || '' });
                }
            }
        }
    }
    if (!entries.length) return null;
    const matched = pageUrl ? entries.filter(e => e.offer && e.offer.url && samePccUrl(e.offer.url, pageUrl)) : [];
    const pool = matched.length ? matched : (entries.length === 1 ? entries : []);
    for (const entry of pool) {
        const info = pccOfferInfo(entry.offer);
        if (!info || info.noFrShipping) continue;
        // Livraison gratuite dès 50 € en France sur les produits vendus par PcComponentes.
        if (info.shipping == null && info.seller === 'PcComponentes' && info.price >= 50) info.shipping = 0;
        const out = { title: String(entry.title || '').replace(/\s+/g, ' ').trim(), price: info.price, seller: info.seller };
        if (info.stock !== null) out.stock = info.stock;
        if (info.shipping != null) out.shipping = info.shipping;
        return out;
    }
    return null;
}

async function pccomponentesSearch(product) {
    const base = 'https://www.pccomponentes.fr';
    const page = await fetchPage(`${base}/buscar/?query=${encodeURIComponent(searchQuery(product))}`, { forceCurl: true, extraHeaders: PCC_HEADERS });
    if (!page) return [];
    const out = [];
    for (const m of page.html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
        let parsed;
        try { parsed = JSON.parse(m[1]); } catch { continue; }
        for (const node of Array.isArray(parsed) ? parsed : [parsed]) {
            if (!node || node['@type'] !== 'ItemList' || !Array.isArray(node.itemListElement)) continue;
            for (const el of node.itemListElement) {
                const p = el && el.item;
                if (!p || !p.name || !p.offers) continue;
                const offer = Array.isArray(p.offers) ? p.offers[0] : p.offers;
                const info = pccOfferInfo(offer);
                if (!info) continue;
                const url = p.url || offer.url || '';
                if (!url) continue;
                const image = Array.isArray(p.image) ? p.image[0] : p.image;
                out.push({
                    title: String(p.name).replace(/\s+/g, ' ').trim(),
                    price: info.price,
                    url,
                    stock: info.stock !== false,
                    image: image || null,
                    seller: info.seller || ''
                });
            }
        }
    }
    return out;
}

async function pccomponentesEnrich(product, cand) {
    if (!cand.url) return null;
    const page = await fetchPage(cand.url, { forceCurl: true, extraHeaders: PCC_HEADERS });
    if (!page) return null;
    const parsed = parsePcComponentesOffer(page.html, cand.url);
    if (!parsed) return null;
    const out = { price: parsed.price, url: cand.url };
    if (parsed.seller) out.seller = parsed.seller;
    if (parsed.stock === false) out.stock = false;
    if (parsed.shipping != null) out.shipping = parsed.shipping;
    return out;
}

/* ============================================================
   AliExpress (fr.aliexpress.com)
   Recherche publique (JSON intégré à la page) + API fiche produit
   (mtop.aliexpress.pdp.pc.query) pour le vendeur et les frais de port.
   ============================================================ */

const md5 = s => crypto.createHash('md5').update(s).digest('hex');
let aliToken = { full: '', enc: '', time: 0 };
const ALI_CACHE_URL = new URL('./aliexpress-cache.json', import.meta.url);
const ALI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let aliCache = null;
let aliBlockedUntil = 0;

function loadAliCache() {
    if (aliCache) return aliCache;
    try {
        aliCache = JSON.parse(readFileSync(ALI_CACHE_URL, 'utf8'));
    } catch {
        aliCache = {};
    }
    if (!aliCache || typeof aliCache !== 'object') aliCache = {};
    return aliCache;
}

function saveAliCache() {
    try {
        writeFileSync(ALI_CACHE_URL, JSON.stringify(aliCache || {}, null, 2) + '\n', 'utf8');
    } catch { /* cache facultatif */ }
}

function extractBalancedJson(text, openIndex) {
    let depth = 0, inStr = false, esc = false;
    for (let i = openIndex; i < text.length; i++) {
        const c = text[i];
        if (inStr) {
            if (esc) esc = false;
            else if (c === '\\') esc = true;
            else if (c === '"') inStr = false;
        } else if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}') {
            depth--;
            if (depth === 0) return text.slice(openIndex, i + 1);
        }
    }
    return '';
}

const ALI_MUA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ALI_MOBILE_HEADERS = {
    'user-agent': ALI_MUA,
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8'
};

// Requête de recherche lisible par AliExpress : sans parenthèses, unités GB/TB.
function aliQuery(product) {
    return String((product && product.name) || '')
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .replace(/[\/\\]/g, ' ')
        .replace(/\bGo\b/g, 'GB')
        .replace(/\bTo\b/g, 'TB')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseAliItemList(html) {
    const key = '"itemList":';
    const k = String(html || '').indexOf(key);
    if (k < 0) return null;
    const start = html.indexOf('{', k + key.length);
    if (start < 0) return null;
    try {
        const data = JSON.parse(extractBalancedJson(html, start));
        return Array.isArray(data.content) ? data.content : null;
    } catch {
        return null;
    }
}

let aliLastSearch = 0;

async function aliexpressSearch(product) {
    // Rythme lent : AliExpress bloque (x5sec) après une trop grande rafale de recherches.
    const wait = aliLastSearch + 2500 - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    aliLastSearch = Date.now();
    const q = aliQuery(product);
    if (!q) return [];
    const slug = encodeURIComponent(q.replace(/\s+/g, '-'));
    let items = null;
    let blocked = false;
    // 1) Page mobile : la liste des articles (itemList) est intégrée sans défi x5sec, prix en euros.
    try {
        const res = await fetch(`https://m.aliexpress.com/wholesale/${slug}.html`, {
            headers: ALI_MOBILE_HEADERS,
            redirect: 'follow',
            signal: AbortSignal.timeout(30000)
        });
        if (res.ok) {
            const html = await res.text();
            items = parseAliItemList(html);
            if (!items && /x5sec|_____tmd_____|punish/i.test(html)) blocked = true;
        }
    } catch { /* nouvel essai sur la page bureau */ }
    // 2) Page bureau historique en secours (souvent bloquée par x5sec elle aussi).
    if (!items) {
        try {
            const page = await fetchPage(`https://fr.aliexpress.com/w/wholesale-${slug}.html`);
            if (page) items = parseAliItemList(page.html);
        } catch { /* échec ci-dessous */ }
    }
    if (!items) {
        if (blocked) throw new Error('AliExpress indisponible (anti-robot)');
        return [];
    }
    const out = [];
    for (const item of items) {
        if (!item || !item.productId) continue;
        const title = String((item.title && (item.title.displayTitle || item.title.seoTitle)) || '').replace(/\s+/g, ' ').trim();
        const price = Number(item.prices && item.prices.salePrice && item.prices.salePrice.minPrice);
        if (!title || !Number.isFinite(price) || price <= 0) continue;
        // Le filtre de correspondance est appliqué par update-prices.mjs (règles AliExpress :
        // titre sans ambiguïté de variante, ou prix de la variante lu sur la fiche produit).
        const points = (item.sellingPoints || []).map(sp => {
            const tag = sp && sp.tagContent && sp.tagContent.tagText ? sp.tagContent.tagText : '';
            const mats = sp && Array.isArray(sp.materials) ? sp.materials.map(m => stripTags(m.value || '')).join(' ') : '';
            const src = sp && sp.source ? String(sp.source) : '';
            return `${tag} ${mats} ${src}`;
        }).join(' ');
        const freeShipping = /livraison gratuite|free shipping|livraison offerte|free_shipping/i.test(points);
        const img = item.image && item.image.imgUrl ? absUrl('https://fr.aliexpress.com', item.image.imgUrl) : null;
        // Vendeur : présent dans les données de la carte pour les articles sponsorisés
        let seller = '';
        try {
            const p4p = item.custom && item.custom.p4pExtendParam ? JSON.parse(item.custom.p4pExtendParam) : null;
            if (p4p && p4p.store_name) seller = String(p4p.store_name).replace(/\s+/g, ' ').trim().slice(0, 80);
        } catch { /* vendeur facultatif */ }
        // La carte de recherche ne donne pas le stock : il n'est confirmé que par la fiche produit.
        const cand = {
            title,
            price: Math.round(price * 100) / 100,
            url: `https://fr.aliexpress.com/item/${item.productId}.html`,
            productId: String(item.productId),
            image: img,
            shipping: freeShipping ? 0 : undefined
        };
        if (seller) cand.seller = seller;
        out.push(cand);
    }
    return out;
}

export async function aliexpressDetail(productId) {
    const API = 'mtop.aliexpress.pdp.pc.query';
    const APPKEY = '12574478';
    const data = JSON.stringify({
        productId,
        _lang: 'fr_FR',
        _currency: 'EUR',
        country: 'FR',
        province: '',
        city: '',
        channel: null,
        pdp_ext_f: null,
        pdpNPI: null,
        sourceType: null,
        clientType: 'pc',
        ext: JSON.stringify({ foreverRandomToken: '', site: 'fra', crawler: false, signedIn: false, host: 'fr.aliexpress.com' })
    });
    const request = async () => {
        const t = Date.now();
        const token = aliToken.full.split('_')[0];
        const sign = md5(`${token}&${t}&${APPKEY}&${data}`);
        const params = new URLSearchParams({ jsv: '2.5.1', appKey: APPKEY, t: String(t), sign, api: API, v: '1.0', type: 'originaljson', dataType: 'json', data });
        const res = await fetch(`https://acs.aliexpress.com/h5/${API}/1.0/?${params.toString()}`, {
            headers: {
                'user-agent': UA,
                'accept': 'application/json, text/plain, */*',
                'accept-language': 'fr-FR,fr;q=0.9',
                'referer': 'https://fr.aliexpress.com/',
                'origin': 'https://fr.aliexpress.com',
                cookie: `_m_h5_tk=${aliToken.full}; _m_h5_tk_enc=${aliToken.enc}; aep_usuc_f=site=fra&c_tp=EUR&region=FR&b_locale=fr_FR`
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(25000)
        });
        const text = await res.text();
        const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
        return { json: JSON.parse(text), setCookies };
    };
    const refreshToken = setCookies => {
        const sc = (setCookies || []).join(';');
        const tk = sc.match(/_m_h5_tk=([^;]+)/);
        const enc = sc.match(/_m_h5_tk_enc=([^;]+)/);
        if (tk) aliToken = { full: tk[1], enc: enc ? enc[1] : aliToken.enc, time: Date.now() };
    };
    const retText = json => (json && Array.isArray(json.ret) ? json.ret.join(' ') : '');

    if (!aliToken.full || Date.now() - aliToken.time > 15 * 60 * 1000) {
        try {
            const first = await request();
            refreshToken(first.setCookies);
            if (/SUCCESS/i.test(retText(first.json))) return first.json;
        } catch { /* nouvel essai ci-dessous */ }
        await new Promise(r => setTimeout(r, 400));
    }
    let r = await request();
    if (/TOKEN_EMPTY|TOKEN_EXOIRED|TOKEN_EXPIRED|SESSION_EXPIRED/i.test(retText(r.json))) {
        refreshToken(r.setCookies);
        await new Promise(r2 => setTimeout(r2, 500));
        r = await request();
    }
    return r.json;
}

function aliMoneyValue(money) {
    if (money == null) return null;
    if (typeof money === 'number') return Number.isFinite(money) && money > 0 ? money : null;
    if (typeof money === 'string') return parsePrice(money);
    if (typeof money === 'object') {
        for (const k of ['value', 'amount', 'price']) {
            const n = Number(money[k]);
            if (money[k] != null && Number.isFinite(n) && n > 0) return n;
        }
        if (money.cent != null && Number.isFinite(Number(money.cent)) && Number(money.cent) > 0) return Number(money.cent) / 100;
        const text = money.formatedAmount || money.formattedPrice || money.salePriceString || money.formattedAmount;
        if (text) return parsePrice(String(text).split('|')[0]);
    }
    return null;
}

// Variantes (SKU) d'une fiche AliExpress : { skuId, label, price, stock }.
// L'API pdp renvoie SKU.skuPaths + PRICE.skuPriceInfoMap ; les anciennes versions renvoyaient skuPriceList.
function extractAliVariants(res) {
    const sku = res && res.SKU ? res.SKU : {};
    const priceMap = (res && res.PRICE && res.PRICE.skuPriceInfoMap) || sku.skuPriceInfoMap || {};
    const valueNames = new Map();
    const props = sku.skuProperties || sku.productSKUPropertyList || [];
    for (const prop of Array.isArray(props) ? props : []) {
        if (!prop || typeof prop !== 'object') continue;
        const pid = prop.skuPropertyId ?? prop.propertyId;
        const vals = prop.skuPropertyValues || prop.propertyValueList || prop.propertyValues || [];
        for (const v of Array.isArray(vals) ? vals : []) {
            if (!v || typeof v !== 'object') continue;
            const vid = v.propertyValueId ?? v.skuPropertyValueId ?? v.valueId ?? v.id;
            const name = v.propertyValueDisplayName || v.propertyValueName || v.skuPropertyValueDisplayName || v.name || '';
            if (pid != null && vid != null && name) valueNames.set(`${pid}:${vid}`, String(name).trim());
        }
    }
    const paths = [
        ...Object.values(sku.skuPaths && typeof sku.skuPaths === 'object' ? sku.skuPaths : {}),
        ...(Array.isArray(sku.skuPriceList) ? sku.skuPriceList : []),
        ...(Array.isArray(res && res.PRICE && res.PRICE.skuPriceList) ? res.PRICE.skuPriceList : [])
    ];
    const out = [];
    const seen = new Set();
    for (const path of paths) {
        if (!path || typeof path !== 'object') continue;
        const skuId = String(path.skuId ?? path.skuIdStr ?? path.skuIdString ?? '');
        if (!skuId || seen.has(skuId)) continue;
        const mapInfo = priceMap[skuId];
        const info = mapInfo && typeof mapInfo === 'object' ? mapInfo : path;
        // Prix courant : salePrice, puis warmUpPrice / activité, puis originalPrice en dernier recours
        const price = aliMoneyValue(info.salePrice) ?? aliMoneyValue(info.warmUpPrice)
            ?? aliMoneyValue(info.skuActivityAmount) ?? aliMoneyValue(info.activityAmount)
            ?? aliMoneyValue(info.originalPrice) ?? aliMoneyValue(info.skuAmount) ?? aliMoneyValue(info);
        if (!price) continue;
        const labels = [];
        if (typeof path.skuAttr === 'string' && path.skuAttr) {
            for (const seg of path.skuAttr.split(';')) {
                const m = seg.match(/^\d+:\d+#(.+)$/);
                if (m) labels.push(m[1].trim());
            }
        }
        if (!labels.length) {
            const rawPath = String(path.path ?? path.skuPropIds ?? '');
            for (const m of rawPath.matchAll(/(\d+):(\d+)/g)) {
                const name = valueNames.get(`${m[1]}:${m[2]}`);
                if (name) labels.push(name);
            }
        }
        if (!labels.length) {
            for (const k of ['skuAttrName', 'skuName', 'skuAttrText']) {
                if (typeof path[k] === 'string' && path[k]) labels.push(path[k]);
            }
        }
        const stockRaw = path.skuStock ?? path.stock ?? path.availQuantity ?? path.quantity;
        const hasStockInfo = path.salable != null || (stockRaw != null && Number.isFinite(Number(stockRaw)));
        const soldOut = path.salable === false || (stockRaw != null && Number(stockRaw) === 0);
        out.push({
            skuId,
            label: labels.join(' ').replace(/\s+/g, ' ').trim().slice(0, 160),
            price: Math.round(price * 100) / 100,
            stock: hasStockInfo ? !soldOut : undefined
        });
        seen.add(skuId);
    }
    return out;
}

async function aliexpressEnrich(product, cand) {
    if (!cand.productId) return {};
    const out = { url: `https://fr.aliexpress.com/item/${cand.productId}.html` };

    // Détail déjà relevé (vendeur, frais de port, variantes) : cache 24 h pour éviter les blocages anti-bot.
    const cache = loadAliCache();
    const cached = cache[cand.productId];
    if (cached && typeof cached === 'object' && Date.now() - Number(cached.ts || 0) < ALI_CACHE_TTL_MS) {
        if (cached.title) out.title = cached.title;
        if (cached.seller) out.seller = cached.seller;
        if (cached.shipping != null) out.shipping = cached.shipping;
        if (typeof cached.stock === 'boolean') out.stock = cached.stock;
        if (Array.isArray(cached.variants) && cached.variants.length) out.variants = cached.variants;
        return out;
    }
    if (Date.now() < aliBlockedUntil) return {};

    let json;
    try {
        json = await aliexpressDetail(cand.productId);
    } catch {
        return {};
    }
    const ret = json && Array.isArray(json.ret) ? json.ret.join(' ') : '';
    if (/USER_VALIDATE|RGV587/i.test(ret)) {
        // Refus anti-robot de la fiche produit : on garde le prix de la recherche et on réessaie plus tard.
        aliBlockedUntil = Date.now() + 60 * 60 * 1000;
        return {};
    }
    const res = json && json.data && json.data.result;
    if (!res) return {};
    const title = res.PRODUCT_TITLE && res.PRODUCT_TITLE.text ? String(res.PRODUCT_TITLE.text).replace(/\s+/g, ' ').trim() : '';
    if (title) out.title = title;
    const variants = extractAliVariants(res);
    if (variants.length) out.variants = variants;

    const priceInfo = res.PRICE && res.PRICE.targetSkuPriceInfo;
    if (priceInfo) {
        const raw = priceInfo.salePriceString || priceInfo.salePriceLocal || '';
        const price = parsePrice(String(raw).split('|')[0]);
        if (price) out.price = price;
    }

    const shop = res.SHOP_CARD_PC || {};
    const seller = shop.storeName ? String(shop.storeName).replace(/\s+/g, ' ').trim() : '';
    if (seller) out.seller = seller;

    let shipping = null;
    const options = res.SHIPPING && Array.isArray(res.SHIPPING.deliveryLayoutInfo) ? res.SHIPPING.deliveryLayoutInfo : [];
    for (const opt of options) {
        const b = opt && opt.bizData;
        if (!b) continue;
        let fee = null;
        if (b.shippingFee === 'free') fee = 0;
        else if (b.shippingFee === 'charge' || b.displayAmount != null) {
            const n = Number(b.displayAmount);
            fee = Number.isFinite(n) && n >= 0 ? n : parsePrice(String(b.formattedAmount || ''));
        }
        if (fee != null) shipping = shipping == null ? fee : Math.min(shipping, fee);
    }
    if (shipping != null) out.shipping = Math.round(shipping * 100) / 100;

    // Stock : uniquement s'il est confirmé par la fiche (variantes ou annonce). Sinon inconnu (absent).
    const sku = res.SKU || {};
    const paths = Array.isArray(sku.skuPaths) ? sku.skuPaths : Object.values(sku.skuPaths && typeof sku.skuPaths === 'object' ? sku.skuPaths : {});
    const stockOf = p => {
        if (!p) return null;
        const raw = p.skuStock ?? p.stock ?? p.availQuantity ?? p.quantity;
        if (p.salable === false) return 0;
        if (raw != null && Number.isFinite(Number(raw))) return Number(raw);
        if (p.salable === true) return 1;
        return null;
    };
    const pathStocks = paths.map(stockOf).filter(v => v != null);
    let stock;
    if (pathStocks.length) stock = pathStocks.some(v => v > 0);
    else if (variants.some(v => v.stock === true)) stock = true;
    else if (variants.length && variants.every(v => v.stock === false)) stock = false;
    else if (sku.allSkuNotSalable === true || sku.selectedSkuSaleable === false) stock = false;
    else if (sku.allSkuNotSalable === false || sku.selectedSkuSaleable === true) stock = true;
    if (stock !== undefined) out.stock = stock;

    cache[cand.productId] = {
        seller: out.seller || '',
        shipping: out.shipping != null ? out.shipping : null,
        title,
        stock: out.stock,
        price: out.price || null,
        variants: variants.length ? variants : undefined,
        ts: Date.now()
    };
    saveAliCache();
    return out;
}

export const EXTRA_RETAILERS = [
    { name: 'Grosbill', search: grosbillSearch },
    { name: '1FODiscount', search: f1odSearch },
    { name: 'Caseking', search: casekingSearch },
    { name: 'Alternate', search: alternateSearch },
    { name: 'Cybertek', search: cybertekSearch },
    { name: 'Reichelt', search: reicheltSearch },
    { name: 'Amazon.fr', search: amazonSearchFactory('https://www.amazon.fr'), enrich: amazonEnrich },
    { name: 'Amazon.de', search: amazonSearchFactory('https://www.amazon.de', true), enrich: amazonForeignEnrichFactory('https://www.amazon.de') },
    { name: 'Amazon.es', search: amazonSearchFactory('https://www.amazon.es', true), enrich: amazonForeignEnrichFactory('https://www.amazon.es') },
    { name: 'Amazon.it', search: amazonSearchFactory('https://www.amazon.it', true), enrich: amazonForeignEnrichFactory('https://www.amazon.it') },
    { name: 'PcComponentes', search: pccomponentesSearch, enrich: pccomponentesEnrich },
    { name: 'AliExpress', search: aliexpressSearch, enrich: aliexpressEnrich }
];
