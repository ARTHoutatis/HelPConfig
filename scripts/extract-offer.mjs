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
    const tryParse = raw => {
        const cleaned = String(raw || '')
            .replace(/^<!--|-->$/g, '')
            .replace(/^<!\[CDATA\[|\]\]>$/g, '')
            .replace(/^\uFEFF/, '')
            .trim()
            .replace(/;\s*$/, '')
            .replace(/,\s*([}\]]\s*)$/g, '$1');
        if (!cleaned) return null;
        try {
            return JSON.parse(cleaned);
        } catch {
            return null;
        }
    };
    while ((m = JSONLD_RE.exec(text))) {
        const raw = m[1].trim();
        if (!raw) continue;
        const whole = tryParse(raw);
        if (whole != null) {
            out.push(whole);
            continue;
        }
        // Certaines pages collent plusieurs objets ou ajoutent un point-virgule : on retente un par un.
        for (const part of raw.replace(/;\s*$/, '').split(/;\s*\n(?=\s*[{[])|\)\s*\]\s*\[|\s*\]\s*\[|\}\s*\{/)) {
            const cleanedPart = String(part || '').trim().replace(/^[,;]+|[,;]+$/g, '');
            if (!cleanedPart) continue;
            const parsed = tryParse(cleanedPart);
            if (parsed != null) out.push(parsed);
        }
        continue;
    }
    return out;
}

// Nettoie un titre HTML (entités courantes, espaces multiples).
function cleanTitle(value) {
    return String(value == null ? '' : value)
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;|&#34;/gi, '"')
        .replace(/&#0?39;|&apos;|&#x27;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/&euro;/gi, '€').replace(/&deg;/gi, '°').replace(/&times;/gi, 'x')
        .replace(/&eacute;/gi, 'é').replace(/&egrave;/gi, 'è').replace(/&agrave;/gi, 'à').replace(/&ccedil;/gi, 'ç')
        .replace(/&uuml;/gi, 'ü').replace(/&ouml;/gi, 'ö').replace(/&auml;/gi, 'ä').replace(/&szlig;/gi, 'ß')
        .replace(/&Eacute;/g, 'É').replace(/&Egrave;/g, 'È').replace(/&Agrave;/g, 'À').replace(/&Ccedil;/g, 'Ç')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/\s+/g, ' ').trim();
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

// Prix texte -> nombre. Gère « 1 299,00 € », « 1,299.00 », « 129.99 », « 129,99 € », « 1.149 » (milliers).
export function parsePriceText(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
    let s = String(value == null ? '' : value)
        .replace(/[\u00a0\u202f\u2009\s]/g, '')
        .replace(/[−–—]/g, '-')
        .replace(/[^\d.,-]/g, '')
        .trim();
    if (!s || s === '-' || s === '.' || s === ',') return null;
    if (s.startsWith('-')) return null;
    s = s.replace(/-/g, '');
    const commas = (s.match(/,/g) || []).length;
    const dots = (s.match(/\./g) || []).length;
    if (commas && dots) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(/,/g, '.');
        else s = s.replace(/,/g, '');
    } else if (commas) {
        // Un seul séparateur suivi de 3 chiffres (1,149) : milliers ; sinon virgule décimale.
        if (commas === 1) s = /^\d{1,3},\d{3}$/.test(s) ? s.replace(',', '') : s.replace(',', '.');
        else {
            const parts = s.split(',');
            const last = parts.pop();
            s = parts.join('') + (last.length <= 2 ? '.' + last : last);
        }
    } else if (dots) {
        // « 1.149 » : point des milliers ; « 129.99 » ou « 129.9 » : point décimal.
        if (dots === 1) s = /^\d{1,3}\.\d{3}$/.test(s) ? s.replace('.', '') : s;
        else {
            const parts = s.split('.');
            const last = parts.pop();
            s = parts.join('') + (last.length <= 2 ? '.' + last : last);
        }
    }
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function foldText(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// Disponibilité schema.org -> 'in_stock' | 'out_of_stock' | 'preorder' | 'unknown'.
export function normalizeAvailability(value) {
    const v = foldText(value);
    if (!v) return 'unknown';
    if (/outofstock|out of stock|soldout|sold out|out_of_stock|discontinued|rupture|epuise|epuisee|agotado|esaurito|nicht verfugbar|nicht lieferbar|ausverkauft|indisponible|non disponible|unavailable/.test(v)) return 'out_of_stock';
    if (/preorder|pre order|precommande|pre-commande|vorbestell|reserva/.test(v)) return 'preorder';
    if (/backorder|back order|sur commande|nachbestell/.test(v)) return 'preorder';
    if (/instock|in stock|en stock|onlineonly|instoreonly|limitedavailability|limited availability|in_stock|disponible|disponibile|auf lager|lieferbar|sofort verfugbar|wenige stuck|in magazzino/.test(v)) return 'in_stock';
    return 'unknown';
}

// Condition schema.org -> 'new' | 'used' | 'refurbished' | 'unknown'.
export function normalizeCondition(value) {
    const v = foldText(value);
    if (!v) return 'unknown';
    if (/refurb|recondition|reacondicion|wie neu|generalüberholt/.test(v)) return 'refurbished';
    if (/used|occasion|gebraucht|second hand|segunda mano|usato/.test(v)) return 'used';
    if (/new|neuf|nuovo|neuwertig|brand new/.test(v)) return 'new';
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
    const rawDetails = offer && offer.shippingDetails;
    const details = (Array.isArray(rawDetails) ? rawDetails : [firstValue(rawDetails)]).flatMap(d => (Array.isArray(d) ? d : [d]))
        .filter(sd => sd && typeof sd === 'object');
    let best = null;
    let anyFree = false;
    for (const sd of details) {
        if (sd.isFree === true || sd.isFree === 'True' || sd.isFree === 'true' || sd.isFree === 1) anyFree = true;
        const rawRates = sd.shippingRate;
        const rates = (Array.isArray(rawRates) ? rawRates : [firstValue(rawRates)]).filter(r => r && typeof r === 'object');
        for (const rate of rates) {
            const cur = String(firstValue(rate.priceCurrency) || '').toUpperCase();
            if (cur && !/^(EUR|€)$/.test(cur)) continue;
            const raw = firstValue(rate.value);
            let value = null;
            if (raw != null && raw !== '') {
                const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
                value = Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : parsePriceText(raw);
            }
            if (value != null) {
                if (value === 0) anyFree = true;
                if (best == null || value < best) best = value;
            }
        }
    }
    if (best != null) return { shipping: best, freeShipping: anyFree || best === 0 };
    if (anyFree) return { shipping: 0, freeShipping: true };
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
    const name = cleanTitle(firstValue(product.name) || '');
    let brand = firstValue(product.brand);
    if (brand && typeof brand === 'object') brand = firstValue(brand.name);
    brand = cleanTitle(brand || '');
    const gtin = String(firstValue(product.gtin13 || product.gtin || product.gtin12 || product.gtin14 || product.gtin8 || product.ean || product.mpn || product.sku) || '');
    const sku = String(firstValue(product.sku || product.mpn || '') || '');
    const imageCandidates = Array.isArray(product.image) ? product.image : [product.image];
    let image = '';
    for (const candidate of imageCandidates) {
        const raw = candidate && typeof candidate === 'object' ? firstValue(candidate.url || candidate['@id'] || candidate.contentUrl) : candidate;
        if (typeof raw === 'string' && /^https?:\/\//i.test(raw.trim())) { image = raw.trim(); break; }
    }
    const resolveUrl = raw => {
        if (typeof raw !== 'string' || !raw.trim()) return '';
        try { return new URL(raw.trim(), pageUrl || 'https://example.invalid').toString(); } catch { return raw.trim(); }
    };
    const productUrl = (() => {
        const u = firstValue(product.url);
        if (typeof u === 'string') return resolveUrl(u);
        if (u && typeof u === 'object') return resolveUrl(String(firstValue(u['@id'] || u.url) || ''));
        return resolveUrl(pageUrl) || pageUrl || '';
    })();
    const offers = offerList(product.offers);
    if (!offers.length && product.price != null) {
        offers.push({ '@type': 'Offer', price: product.price, priceCurrency: product.priceCurrency, availability: product.availability, url: productUrl });
    }
    const out = [];
    for (const offer of offers) {
        if (!offer || typeof offer !== 'object') continue;
        // priceSpecification peut être un objet ou une liste (prix, TVA, livraison…).
        const specs = (Array.isArray(offer.priceSpecification) ? offer.priceSpecification : [firstValue(offer.priceSpecification)])
            .filter(spec => spec && typeof spec === 'object');
        const specPrice = specs.map(spec => parsePriceText(firstValue(spec.price) ?? firstValue(spec.value) ?? firstValue(spec.minPrice))).find(v => v != null);
        const specCurrency = specs.map(spec => String(firstValue(spec.priceCurrency) || '').toUpperCase()).find(Boolean);
        const rawPrice = firstValue(offer.price) ?? firstValue(offer.lowPrice) ?? firstValue(offer.minPrice);
        const priceObj = rawPrice && typeof rawPrice === 'object' ? rawPrice : null;
        const cur = String(firstValue(offer.priceCurrency) || (priceObj && priceObj.priceCurrency) || specCurrency || firstValue(product.priceCurrency) || '').toUpperCase();
        if (cur && !/^(EUR|€)$/.test(cur)) continue;
        const price = parsePriceText(priceObj ? (firstValue(priceObj.value ?? priceObj.amount ?? priceObj.price)) : rawPrice) ?? specPrice;
        if (price == null) continue;
        const high = parsePriceText(firstValue(offer.highPrice) ?? firstValue(offer.maxPrice)) ?? (() => {
            const h = specs.map(spec => parsePriceText(firstValue(spec.maxPrice))).find(v => v != null);
            return h != null ? h : null;
        })();
        const ship = shippingFromOffer(offer);
        let productSeller = firstValue(product.seller);
        if (productSeller && typeof productSeller === 'object') productSeller = firstValue(productSeller.name);
        const seller = sellerName(offer) || cleanTitle(productSeller || '');
        const availability = normalizeAvailability(firstValue(offer.availability || product.availability));
        const condition = normalizeCondition(firstValue(offer.itemCondition || product.itemCondition) || '');
        const url = (() => {
            const u = firstValue(offer.url);
            if (typeof u === 'string' && u.trim()) return resolveUrl(u);
            if (u && typeof u === 'object') return resolveUrl(String(firstValue(u['@id'] || u.url) || '')) || productUrl;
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
    const PRICE_KEYS = ['price', 'currentPrice', 'salePrice', 'finalPrice', 'unitPrice', 'prix', 'priceValue', 'amount', 'priceIncVat', 'priceTTC', 'minPrice', 'priceEur', 'priceEuros', 'regularPrice'];
    const NAME_KEYS = ['name', 'title', 'productName', 'product_name', 'productTitle', 'label', 'nom', 'designation', 'libelle', 'libelleProduit', 'nomProduit'];
    const URL_KEYS = ['url', 'link', 'productUrl', 'productLink', 'productHref', 'uri', 'href', 'slug', 'path'];
    const STOCK_KEYS = ['inStock', 'stock', 'available', 'availability', 'isAvailable', 'disponible', 'disponibilidad', 'enStock'];
    const out = [];
    const seen = new Set();
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 10) return;
        if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return; }
        const priceKey = PRICE_KEYS.find(k => node[k] != null && (typeof node[k] === 'number' || typeof node[k] === 'string' || (typeof node[k] === 'object' && (node[k].value != null || node[k].amount != null || node[k].price != null || node[k].gross != null))));
        const nameKey = NAME_KEYS.find(k => typeof node[k] === 'string' && node[k].trim());
        if (priceKey && nameKey) {
            const rawPrice = node[priceKey] && typeof node[priceKey] === 'object' ? (node[priceKey].value ?? node[priceKey].amount ?? node[priceKey].price ?? node[priceKey].gross) : node[priceKey];
            const price = parsePriceText(rawPrice);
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
                else if (typeof stockRaw === 'object') stock = normalizeAvailability(stockRaw.availability || stockRaw.status || '') !== 'out_of_stock';
                else if (typeof stockRaw === 'string') {
                    const norm = normalizeAvailability(stockRaw);
                    if (norm === 'out_of_stock') stock = false;
                    else if (norm === 'in_stock' || norm === 'preorder') stock = true;
                    else stock = !/out|rupture|epuise|epuisee|agotado|false|^0$/i.test(stockRaw.trim());
                }
                const priceCurrency = (node[priceKey] && typeof node[priceKey] === 'object' ? (node[priceKey].currency || node[priceKey].priceCurrency) : null) || node.currency || node.priceCurrency || node.devise || 'EUR';
                const seller = sellerName(node) || cleanTitle(node.merchant || node.sellerName || node.vendeur || node.brand || '');
                const key = `${node[nameKey]}|${price}|${url}|${seller}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    out.push({ name: cleanTitle(node[nameKey]), url, price, currency: String(priceCurrency).toUpperCase(), stock, seller });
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
    const tags = [...text.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0]);
    const meta = (...names) => {
        for (const tag of tags) {
            const keyM = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i);
            if (!keyM) continue;
            if (!names.some(name => keyM[1].toLowerCase() === name)) continue;
            const contentM = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
            if (contentM) return cleanTitle(contentM[1]);
        }
        return '';
    };
    const price = parsePriceText(meta('product:price:amount', 'og:price:amount', 'price', 'product:price'));
    if (price == null) return [];
    const currency = (meta('product:price:currency', 'og:price:currency', 'pricecurrency', 'priceCurrency') || 'EUR').toUpperCase();
    if (!/^(EUR|€)$/.test(currency)) return [];
    const title = meta('og:title', 'twitter:title', 'name') || cleanTitle((text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const availability = normalizeAvailability(meta('product:availability', 'og:availability', 'availability', 'itemcondition'));
    const brand = meta('product:brand', 'og:brand', 'brand');
    const image = meta('og:image', 'og:image:secure_url', 'twitter:image', 'image');
    const seller = meta('og:site_name', 'product:seller', 'seller');
    return [{ name: title, url: pageUrl || '', price, currency, availability, stock: availability === 'in_stock', condition: 'unknown', seller: seller && seller !== title ? seller : '', brand, gtin: '', sku: '', image, priceHigh: null, shipping: null, freeShipping: false }];
}

// Chaîne complète : JSON-LD d'abord, balises meta en secours.
export function extractOfferFromHtml(html, pageUrl = '') {
    const jsonLd = extractJsonLdOffers(html, pageUrl);
    if (jsonLd.length) return { source: 'json-ld', offers: jsonLd };
    const meta = extractMetaOffer(html, pageUrl);
    if (meta.length) return { source: 'meta', offers: meta };
    return { source: 'none', offers: [] };
}
