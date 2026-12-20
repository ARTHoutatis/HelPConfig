/* Visuel d'un produit à partir de son lien : GET /api/link-image?url=...
   Lit og:image / twitter:image / image_src / JSON-LD (produit) sur la page de la boutique,
   ou déduit l'image Amazon du code ASIN. Réponse : { image: "https://…" } ou { image: null }. */

const ALLOWED_DOMAINS = [
    'ldlc.com', 'amazon.fr', 'materiel.net', 'rueducommerce.fr', 'cybertek.fr',
    'grosbill.com', '1fodiscount.com', 'alternate.fr', 'alternate.de', 'caseking.de',
    'reichelt.com', 'reichelt.de', 'infomaxparis.com', 'compumsa.eu', 'topachat.com',
    'fnac.com', 'cdiscount.com', 'boulanger.com', 'darty.com', 'leclerc.fr',
    'carrefour.fr', 'auchan.fr', 'ebay.fr', 'aliexpress.com'
];
const MAX_HTML_BYTES = 400000;
const FETCH_TIMEOUT_MS = 8000;

function isAllowedHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host) return false;
    return ALLOWED_DOMAINS.some(domain => host === domain || host.endsWith('.' + domain));
}

function parseTarget(raw) {
    let value = String(raw || '').trim();
    if (!value) return null;
    if (!/^https?:\/\//i.test(value)) value = 'https://' + value;
    let url;
    try {
        url = new URL(value);
    } catch (e) {
        return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!isAllowedHost(url.hostname)) return null;
    return url;
}

function amazonAsin(url) {
    const host = url.hostname.toLowerCase();
    if (!/(^|\.)amazon\./.test(host)) return '';
    let path = '';
    try {
        path = decodeURIComponent(url.pathname || '');
    } catch (e) {
        path = url.pathname || '';
    }
    const match = path.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i);
    return match ? match[1].toUpperCase() : '';
}

function amazonImageUrl(asin) {
    return asin ? `https://images-na.ssl-images-amazon.com/images/P/${asin}.09._SX300_.jpg` : '';
}

function decodeEntities(value) {
    return String(value || '')
        .replace(/&amp;|&#38;|&#x26;/gi, '&')
        .replace(/&quot;|&#34;|&#x22;/gi, '"')
        .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
        .replace(/&#x2f;|&#47;/gi, '/')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>');
}

function resolveImageUrl(raw, baseUrl) {
    const value = decodeEntities(String(raw || '').trim());
    if (!value || /^data:/i.test(value)) return '';
    try {
        const url = new URL(value, baseUrl);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        if (url.href.length > 600) return '';
        return url.href;
    } catch (e) {
        return '';
    }
}

function extractImageFromHtml(html, baseUrl) {
    const candidates = [];
    // 1. Balises meta : og:image, twitter:image…
    for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
        const tag = match[0];
        const key = (tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
        const content = (tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
        if (!key || !content) continue;
        const name = key.trim().toLowerCase();
        if (name === 'og:image' || name === 'og:image:secure_url' || name === 'og:image:url') {
            candidates.push({ value: content, priority: 0 });
        } else if (name === 'twitter:image' || name === 'twitter:image:src') {
            candidates.push({ value: content, priority: 1 });
        }
    }
    // 2. <link rel="image_src">
    for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
        const tag = match[0];
        if (!/\brel\s*=\s*["']image_src["']/i.test(tag)) continue;
        const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1];
        if (href) candidates.push({ value: href, priority: 2 });
    }
    // 3. Données structurées JSON-LD de type Product
    for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        const block = match[1];
        if (!/"@type"\s*:\s*(?:"[^"]*Product[^"]*"|\[[^\]]*Product)/i.test(block)) continue;
        const imageMatch = block.match(/"image"\s*:\s*(?:"([^"]+)"|\[\s*"([^"]+)")/i);
        const value = imageMatch && (imageMatch[1] || imageMatch[2]);
        if (value) candidates.push({ value, priority: 3 });
    }
    candidates.sort((a, b) => a.priority - b.priority);
    for (const candidate of candidates) {
        const resolved = resolveImageUrl(candidate.value, baseUrl);
        if (resolved) return resolved;
    }
    return '';
}

async function readHtmlCapped(response, maxBytes) {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (total < maxBytes) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || !value.length) continue;
            chunks.push(value);
            total += value.length;
        }
    } catch (e) {
        // Lecture interrompue : on garde ce qui a déjà été reçu.
    }
    try { await reader.cancel(); } catch (e) { /* rien */ }
    const bytes = new Uint8Array(Math.min(total, maxBytes));
    let offset = 0;
    for (const chunk of chunks) {
        if (offset >= bytes.length) break;
        const part = chunk.length > bytes.length - offset ? chunk.subarray(0, bytes.length - offset) : chunk;
        bytes.set(part, offset);
        offset += part.length;
    }
    return new TextDecoder('utf-8').decode(bytes);
}

export async function findProductImage(raw) {
    const url = parseTarget(raw);
    if (!url) return { image: null };
    // Amazon : la page est très lourde ; l'image se déduit directement du code ASIN.
    if (/(^|\.)amazon\./i.test(url.hostname.toLowerCase())) {
        return { image: amazonImageUrl(amazonAsin(url)) || null };
    }
    try {
        const response = await fetch(url.href, {
            headers: {
                'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8'
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
        });
        if (!response.ok) return { image: null };
        const finalUrl = response.url || url.href;
        let finalHost = '';
        try { finalHost = new URL(finalUrl).hostname; } catch (e) { finalHost = ''; }
        if (!isAllowedHost(finalHost)) return { image: null };
        const type = (response.headers.get('content-type') || '').toLowerCase();
        if (type && !type.includes('html') && !type.includes('xml')) return { image: null };
        const html = await readHtmlCapped(response, MAX_HTML_BYTES);
        return { image: extractImageFromHtml(html, finalUrl) || null };
    } catch (e) {
        return { image: null };
    }
}

export default async (request) => {
    let image = null;
    try {
        const requestUrl = new URL(request.url);
        const target = requestUrl.searchParams.get('url') || '';
        if (target) ({ image } = await findProductImage(target));
    } catch (e) {
        image = null;
    }
    return new Response(JSON.stringify({ image }), {
        status: 200,
        headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'public, max-age=3600'
        }
    });
};
