/**
 * Extraction légère des offres produits, pensée pour tourner sans navigateur dans le cloud.
 *
 * 1. JSON-LD schema.org (priorité) : lire les blocs <script type="application/ld+json"> de la page
 *    et en sortir les offres normalisées (Product / ProductGroup / ItemList, Offer / AggregateOffer).
 * 2. API interne : à partir d'une URL d'API publique observée dans le navigateur (une seule fois),
 *    créer un modèle d'URL (apiTemplateFromUrl) et rejouer l'appel en HTTP simple (fillApiTemplate).
 * 3. Nettoyage : prix texte FR/EN, devise, disponibilité, vendeur, port, état du produit.
 *
 * Aucune dépendance externe. Fonctions pures et testables (scripts/test-extract.mjs).
 */

const JSONLD_RE = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

// Extrait et parse tous les blocs JSON-LD d'une page HTML. Ignore les blocs invalides sans lever d'erreur.
export function extractJsonLdBlocks(html) {
    const out = [];
    const text = String(html || '');
    let m;
    JSONLD_RE.lastIndex = 0;
    while ((m = JSONLD_RE.exec(text))) {
        const raw = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
        if (!raw) continue;
        try {
            out.push(JSON.parse(raw));
        } catch {
            // Certaines pages collent plusieurs objets ou ajoutent un point-virgule : on retente un par un.
            for (const part of raw.split(/;?\s*\n(?=\s*\{)/)) {
                try { out.push(JSON.parse(part.trim().replace(/;\s*$/, ''))); } catch { /* bloc ignoré */ }
            }
        }
    }
    return out;
}

function typesOf(node) {
    const t = node && node['@type'];
    if (!t) return [];
    const arr = Array.isArray(t) ? t : [t];
    return arr.map(v => String(v).toLowerCase());
}

function isType(node, ...names) {
    const types = typesOf(node);
    return names.some(n => types.some(t => t === n || t.endsWith('/' + n)));
}

// Parcours récursif : renvoie tous les nœuds Product / ProductGroup / ItemList rencontrés.
export function findProductNodes(json, depth = 0) {
    const found = [];
    if (!json || typeof json !== 'object' || depth > 12) return found;
    if (Array.isArray(json)) {
        for (const item of json) found.push(...findProductNodes(item, depth + 1));
        return found;
    }
    if (isType(json, 'product', 'productgroup')) found.push(json);
    if (Array.isArray(json.itemListElement)) {
        for (const el of json.itemListElement) {
            const item = el && typeof el === 'object' && el.item ? el.item : el;
            found.push(...findProductNodes(item, depth + 1));
        }
    }
    for (const key of ['@graph', 'mainEntity', 'hasVariant', 'mainEntityOfPage', 'about']) {
        if (json[key]) found.push(...findProductNodes(json[key], depth + 1));
    }
    return found;
}

// Prix texte -> nombre. Gère « 1 299,00 € », « 1,299.00 », « 129.99 », « 129,99 € ».
export function parsePriceText(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
    let s = String(value == null ? '' : value).replace(/\u00a0/g, ' ').replace(/[^\d.,-]/g, '').trim();
    if (!s) return null;
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) {
        // Virgule décimale : 1 299,00
        s = s.replace(/\./g, '').replace(',', '.');
    } else if (lastDot > lastComma) {
        // Point décimal : 1,299.00
        s = s.replace(/,/g, '');
    } else {
        s = s.replace(',', '.');
    }
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// Disponibilité schema.org -> 'in_stock' | 'out_of_stock' | 'unknown'.
export function normalizeAvailability(value) {
    const v = String(value || '').toLowerCase();
    if (!v) return 'unknown';
    if (/outofstock|out of stock|soldout|sold out|out_of_stock|discontinued|rupture|epuise/.test(v)) return 'out_of_stock';
    if (/instock|in stock|en stock|onlineonly|instoreonly|limitedavailability|limited availability|in_stock|preorder|backorder/.test(v)) {
        return /preorder|backorder/.test(v) ? 'preorder' : 'in_stock';
    }
    return 'unknown';
}

// Condition schema.org -> 'new' | 'used' | 'refurbished' | 'unknown'.
export function normalizeCondition(value) {
    const v = String(value || '').toLowerCase();
    if (!v) return 'unknown';
    if (/refurb|recondition/.test(v)) return 'refurbished';
    if (/used|occasion/.test(v)) return 'used';
    if (/new|neuf/.test(v)) return 'new';
    return 'unknown';
}

function firstValue(v) {
    if (Array.isArray(v)) return v.length ? firstValue(v[0]) : null;
    if (v && typeof v === 'object' && v['@id'] && Object.keys(v).length === 1) return null;
    return v;
}

function sellerName(offer) {
    const s = firstValue(offer && offer.seller);
    if (!s) return '';
    if (typeof s === 'string') return s.trim();
    if (typeof s === 'object') return String(firstValue(s.name) || '').trim();
    return '';
}

function shippingFromOffer(offer) {
    const sd = firstValue(offer && offer.shippingDetails);
    if (!sd || typeof sd !== 'object') return { shipping: null, freeShipping: false };
    const rate = firstValue(sd.shippingRate);
    if (rate && typeof rate === 'object') {
        const cur = String(firstValue(rate.priceCurrency) || '').toUpperCase();
        const raw = firstValue(rate.value);
        const value = raw != null && raw !== '' ? parsePriceText(raw) : null;
        if (value != null) {
            return {
                shipping: /EUR|€/.test(cur) || !cur ? value : null,
                freeShipping: value === 0
            };
        }
    }
    if (sd.isFree !== undefined) return { shipping: null, freeShipping: sd.isFree === true || sd.isFree === 'True' };
    return { shipping: null, freeShipping: false };
}

function offerList(offers) {
    const raw = firstValue(offers);
    if (!raw) return [];
    return Array.isArray(offers) ? offers.flatMap(o => offerList(o)) : (typeof raw === 'object' ? [raw] : []);
}

/**
 * Transforme un nœud Product/ProductGroup (ou une liste) en offres normalisées.
 * Retourne [] si aucun prix exploitable n'est trouvé.
 */
export function offersFromProductNode(product, pageUrl = '') {
    if (!product || typeof product !== 'object') return [];
    const name = String(firstValue(product.name) || '').replace(/\s+/g, ' ').trim();
    let brand = firstValue(product.brand);
    if (brand && typeof brand === 'object') brand = firstValue(brand.name);
    brand = String(brand || '').trim();
    const gtin = String(firstValue(product.gtin13 || product.gtin || product.gtin12 || product.gtin14 || product.ean || product.mpn || product.sku) || '');
    const sku = String(firstValue(product.sku || product.mpn || '') || '');
    const imageRaw = firstValue(product.image);
    const image = typeof imageRaw === 'string' ? imageRaw : (imageRaw && typeof imageRaw === 'object' ? String(firstValue(imageRaw.url) || '') : '');
    const productUrl = (() => {
        const u = firstValue(product.url);
        if (typeof u === 'string') return u;
        if (u && typeof u === 'object') return String(firstValue(u['@id'] || u.url) || '');
        return pageUrl || '';
    })();
    const offers = offerList(product.offers);
    if (!offers.length && product.price != null) {
        offers.push({ '@type': 'Offer', price: product.price, priceCurrency: product.priceCurrency, availability: product.availability, url: productUrl });
    }
    const out = [];
    for (const offer of offers) {
        if (!offer || typeof offer !== 'object') continue;
        const cur = String(firstValue(offer.priceCurrency) || firstValue(product.priceCurrency) || '').toUpperCase();
        if (cur && !/^(EUR|€)$/.test(cur)) continue;
        const price = parsePriceText(firstValue(offer.price) ?? firstValue(offer.lowPrice) ?? firstValue(offer.priceSpecification));
        if (price == null) continue;
        const high = parsePriceText(firstValue(offer.highPrice));
        const ship = shippingFromOffer(offer);
        const seller = sellerName(offer) || (typeof firstValue(product.seller) === 'string' ? firstValue(product.seller) : '');
        const availability = normalizeAvailability(firstValue(offer.availability || product.availability));
        const condition = normalizeCondition(firstValue(offer.itemCondition) || '');
        const url = (() => {
            const u = firstValue(offer.url);
            if (typeof u === 'string') return u;
            return productUrl;
        })();
        out.push({
            name,
            brand,
            gtin,
            sku,
            url,
            image,
            price,
            priceHigh: high && high > price ? high : null,
            currency: cur || 'EUR',
            availability,
            stock: availability === 'in_stock' || availability === 'preorder',
            condition,
            seller,
            shipping: ship.shipping,
            freeShipping: ship.freeShipping
        });
    }
    return out;
}

// Point d'entrée principal : HTML d'une page -> offres JSON-LD normalisées, meilleures d'abord.
export function extractJsonLdOffers(html, pageUrl = '') {
    const blocks = extractJsonLdBlocks(html);
    const products = [];
    for (const block of blocks) products.push(...findProductNodes(block));
    const seen = new Set();
    const out = [];
    for (const p of products) {
        for (const o of offersFromProductNode(p, pageUrl)) {
            const key = `${o.url}|${o.price}|${o.seller}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(o);
        }
    }
    const rank = o => (o.stock ? 0 : 2) + (o.condition === 'new' || o.condition === 'unknown' ? 0 : 1);
    return out.sort((a, b) => (rank(a) - rank(b)) || (a.price - b.price));
}

/* ---------- API interne : modèle d'URL et rejeu sans navigateur ---------- */

// Transforme une URL d'API en modèle réutilisable. Les valeurs des paramètres de requête deviennent
// des variables {nom}, les numéros de page / d'identifiant de chemin deviennent {page}, {id}…
export function apiTemplateFromUrl(rawUrl) {
    let u;
    try { u = new URL(rawUrl); } catch { return null; }
    const params = [...u.searchParams.keys()];
    const template = `${u.origin}${u.pathname}`;
    return {
        url: template,
        params,
        endpoint: template,
        paramsTemplate: Object.fromEntries(params.map(k => [k, `{${k}}`]))
    };
}

// Remplit un modèle d'API avec des valeurs. Les paramètres absents sont retirés de l'URL.
export function fillApiTemplate(template, values = {}) {
    if (!template || !template.endpoint) return '';
    const u = new URL(template.endpoint);
    if (template.paramsTemplate) {
        for (const [key, pattern] of Object.entries(template.paramsTemplate)) {
            const value = values[key];
            if (value === undefined || value === null || value === '') continue;
            u.searchParams.set(key, String(pattern).includes('{page}') ? String(pattern).replace('{page}', String(value)) : String(value));
        }
    }
    return u.toString();
}

// Extrait une liste d'objets produits d'une réponse JSON d'API interne : trouve les tableaux
// d'objets contenant un prix (price / currentPrice / salePrice / prix…) et renvoie des offres brutes.
export function offersFromApiPayload(payload, pageUrl = '') {
    const PRICE_KEYS = ['price', 'currentPrice', 'salePrice', 'finalPrice', 'unitPrice', 'prix', 'priceValue', 'amount'];
    const NAME_KEYS = ['name', 'title', 'productName', 'label', 'nom', 'designation'];
    const URL_KEYS = ['url', 'link', 'productUrl', 'uri', 'href', 'slug'];
    const STOCK_KEYS = ['inStock', 'stock', 'available', 'availability', 'isAvailable', 'disponible'];
    const out = [];
    const seen = new Set();
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 10) return;
        if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return; }
        const priceKey = PRICE_KEYS.find(k => node[k] != null && (typeof node[k] === 'number' || typeof node[k] === 'string' || (typeof node[k] === 'object' && (node[k].value != null || node[k].amount != null))));
        const nameKey = NAME_KEYS.find(k => typeof node[k] === 'string' && node[k].trim());
        if (priceKey && nameKey) {
            const price = parsePriceText(node[priceKey] && typeof node[priceKey] === 'object' ? node[priceKey].value ?? node[priceKey].amount : node[priceKey]);
            if (price != null) {
                const rawUrl = URL_KEYS.map(k => node[k]).find(v => typeof v === 'string' && v.trim());
                let url = '';
                if (rawUrl) {
                    try { url = new URL(rawUrl, pageUrl || 'https://example.invalid').toString(); } catch { url = rawUrl; }
                }
                const stockRaw = STOCK_KEYS.map(k => node[k]).find(v => v !== undefined && v !== null);
                let stock = true;
                if (typeof stockRaw === 'boolean') stock = stockRaw;
                else if (typeof stockRaw === 'number') stock = stockRaw > 0;
                else if (typeof stockRaw === 'string') stock = !/out|rupture|epuise|false|0/i.test(stockRaw) && normalizeAvailability(stockRaw) !== 'out_of_stock';
                const key = `${node[nameKey]}|${price}|${url}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    out.push({ name: String(node[nameKey]).replace(/\s+/g, ' ').trim(), url, price, currency: String(node.currency || node.priceCurrency || 'EUR').toUpperCase(), stock });
                }
            }
        }
        for (const [k, v] of Object.entries(node)) {
            if (v && typeof v === 'object' && !['price', 'offers'].includes(k)) walk(v, depth + 1);
        }
    };
    walk(payload, 0);
    return out;
}

// Extrait une offre de secours depuis les balises meta/Open Graph (dernier recours, sans JSON-LD).
export function extractMetaOffer(html, pageUrl = '') {
    const text = String(html || '');
    const meta = (re) => { const m = text.match(re); return m ? String(m[1] || '').trim() : ''; };
    const price = parsePriceText(meta(/<meta[^>]+property=["'](?:product:price:amount|og:price:amount)["'][^>]+content=["']([^"']+)["']/i)
        || meta(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["'](?:product:price:amount|og:price:amount)["']/i));
    if (price == null) return [];
    const currency = (meta(/<meta[^>]+property=["'](?:product:price:currency|og:price:currency)["'][^>]+content=["']([^"']+)["']/i) || 'EUR').toUpperCase();
    if (!/^(EUR|€)$/.test(currency)) return [];
    const title = meta(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || meta(/<title>([^<]+)<\/title>/i);
    const avail = meta(/<meta[^>]+property=["'](?:product:availability|og:availability)["'][^>]+content=["']([^"']+)["']/i);
    const availability = normalizeAvailability(avail);
    return [{ name: title.replace(/\s+/g, ' ').trim(), url: pageUrl || '', price, currency, availability, stock: availability === 'in_stock', condition: 'unknown', seller: '', brand: '', gtin: '', sku: '', image: '', priceHigh: null, shipping: null, freeShipping: false }];
}

// Chaîne complète : JSON-LD d'abord, balises meta en secours.
export function extractOfferFromHtml(html, pageUrl = '') {
    const jsonLd = extractJsonLdOffers(html, pageUrl);
    if (jsonLd.length) return { source: 'json-ld', offers: jsonLd };
    const meta = extractMetaOffer(html, pageUrl);
    if (meta.length) return { source: 'meta', offers: meta };
    return { source: 'none', offers: [] };
}
