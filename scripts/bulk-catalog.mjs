/**
 * HelPConfig - Croissance de masse du catalogue
 *
 * Les recherches produit par produit ajoutent quelques modèles par passage.
 * Pour viser plus de 10 000 références, ce module parcourt les pages de
 * résultats publiques des boutiques (Caseking, 1FODiscount, Infomax) :
 * chaque page contient des dizaines de produits avec leur prix et leur
 * disponibilité. Les lots sont ensuite transformés en composants et offres
 * par scripts/update-prices.mjs, puis relus automatiquement par lots.
 *
 * Aucune donnée n'est inventée : titre, prix, lien et stock viennent tous de
 * la page publique de la boutique. Seules les boutiques qui répondent sans
 * anti-robot sont utilisées ici.
 */
import { lirePage } from './politesse.mjs';

function decodeEntities(text) {
    return String(text)
        .replace(/&nbsp;|&#160;|&#8203;|\u00a0/g, ' ')
        .replace(/&quot;|&#34;/g, '"')
        .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&euro;/g, '€')
        .replace(/&auml;/g, 'ä').replace(/&ouml;/g, 'ö').replace(/&uuml;/g, 'ü').replace(/&szlig;/g, 'ß')
        .replace(/&Auml;/g, 'Ä').replace(/&Ouml;/g, 'Ö').replace(/&Uuml;/g, 'Ü')
        .replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&agrave;/g, 'à').replace(/&ccedil;/g, 'ç')
        .replace(/&Eacute;/g, 'É').replace(/&egrave;/g, 'è')
        .replace(/&ndash;|&mdash;/g, '-').replace(/&ldquo;|&rdquo;|&#8222;|&#8220;|&#8221;/g, '"')
        .replace(/&times;/g, 'x').replace(/&deg;/g, '°').replace(/&reg;/g, '®').replace(/&trade;/g, '')
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
    return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function absUrl(base, href) {
    if (!href) return '';
    try { return new URL(decodeEntities(href), base).toString(); } catch { return ''; }
}

function round2(n) {
    return Math.round(Number(n) * 100) / 100;
}

function parsePriceText(text) {
    let t = stripTags(text).replace(/€/g, ' ').replace(/[^\d.,\s]/g, '').trim().replace(/\s+/g, '');
    if (!t) return null;
    const lastComma = t.lastIndexOf(',');
    const lastDot = t.lastIndexOf('.');
    if (lastComma > lastDot) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(/,/g, '');
    const n = parseFloat(t);
    return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

// Image principale d'une tuile produit (pages catalogue) : uniquement une image du domaine du marchand,
// avec une extension ou un paramètre d'image, et jamais un logo, une bannière ou un visuel de remplacement.
const IMAGE_BAD_RE = /(logo|banner|banniere|placeholder|no[-_]?image|nopic|sprite|icon|favicon|avatar|flag|picto|loading|spinner|blank|pixel)/i;
function extractTileImage(block, base, rootDomain) {
    const tags = [...String(block).matchAll(/<(?:img|source)\b[^>]*>/gi)].slice(0, 8);
    for (const tagMatch of tags) {
        const tag = tagMatch[0];
        const raws = [];
        for (const attr of ['data-src', 'data-original', 'data-lazy-src', 'data-img', 'src', 'srcset']) {
            const am = tag.match(new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, 'i'));
            if (!am) continue;
            raws.push(attr === 'srcset' ? am[1].split(',')[0].trim().split(/\s+/)[0] : am[1]);
        }
        for (const raw of raws) {
            if (!raw || /^data:/i.test(raw)) continue;
            const url = absUrl(base, raw);
            if (!url) continue;
            let host;
            try { host = new URL(url).hostname.toLowerCase(); } catch { continue; }
            if (!(host === rootDomain || host.endsWith('.' + rootDomain))) continue;
            if (IMAGE_BAD_RE.test(url)) continue;
            if (!/\.(jpe?g|png|webp|avif)(\?|$)/i.test(url) && !/(format=|image=|width=|height=)/i.test(url)) continue;
            return url;
        }
    }
    return '';
}

/* ============================================================
   Caseking (caseking.de) - tuiles JSON intégrées aux résultats
   ============================================================ */

const CASEKING_BASE = 'https://www.caseking.de';

function casekingCategoryPath(tile) {
    return [tile.item_category, tile.item_category2, tile.item_category3].map(v => decodeEntities(v || '')).join(' > ');
}

function casekingCategoryHint(tile) {
    const c1 = decodeEntities(tile.item_category || '');
    const c2 = decodeEntities(tile.item_category2 || '');
    if (/^SALE/.test(c1)) return null;
    if (/Laufwerke/.test(c2)) return 'storage';
    if (/Arbeitsspeicher/.test(c2)) return 'ram';
    if (/Grafikkarten/.test(c2)) return 'gpu';
    if (/Mainboards/.test(c2)) return 'motherboard';
    if (/Netzteile/.test(c2)) return 'psu';
    if (/Computer Gehäuse/.test(c2)) return 'case';
    if (/CPU/.test(c2)) return 'cpu';
    if (/^(Wasserkühlung|Luftkühlung)$/.test(c1)) return 'cooling';
    return null;
}

async function fetchCasekingJob(job) {
    const page = await lirePage(job.url);
    if (!page) return null;
    const html = page.html;
    const re = /data-tracking-product-tile="([^"]+)"/g;
    const matches = [];
    let m;
    while ((m = re.exec(html))) matches.push({ index: m.index, raw: m[1] });
    const candidates = [];
    for (let i = 0; i < matches.length; i++) {
        const cur = matches[i];
        const block = html.slice(cur.index, i + 1 < matches.length ? matches[i + 1].index : cur.index + 30000);
        let data;
        try { data = JSON.parse(decodeEntities(cur.raw)); } catch { continue; }
        const title = String(data.item_name || '').replace(/\s+/g, ' ').trim();
        if (!title || /B-Ware/i.test(title)) continue;
        if (/^SALE/.test(String(data.item_category || ''))) continue;
        const priceNet = Number(data.price);
        if (!Number.isFinite(priceNet) || priceNet <= 0) continue;
        // Les tuiles de recherche Caseking affichent le prix hors TVA ; la fiche affiche le prix TTC (TVA 19 %).
        const price = round2(priceNet * 1.19);
        const idRe = new RegExp(`href="([^"]+\\/${String(data.item_id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.html)"`);
        const linkM = block.match(idRe) || block.match(/href="([^"]+\.html)"/);
        if (!linkM) continue;
        const url = absUrl(CASEKING_BASE, linkM[1]);
        if (!url) continue;
        const hint = casekingCategoryHint(data) || job.categoryHint || null;
        const path = casekingCategoryPath(data);
        let formHint = null;
        if (/Mini-ITX|Mini-Tower/i.test(path) && !/ATX|Midi-Tower|Big-Tower/i.test(path.replace(/Mini-ITX|Mini-Tower/gi, ''))) formHint = ['ITX'];
        else if (/Micro-ATX/i.test(path) && !/Midi-Tower|Big-Tower|E-ATX/i.test(path.replace(/Micro-ATX/gi, ''))) formHint = ['mATX', 'ITX'];
        else if (/Midi-Tower|Big-Tower|E-ATX|Computer Gehäuse/i.test(path)) formHint = ['ATX', 'mATX', 'ITX'];
        candidates.push({
            title,
            price,
            url,
            stock: /^in_stock$/i.test(String(data.stock_status || '')),
            image: extractTileImage(block, CASEKING_BASE, 'caseking.de'),
            categoryHint: hint,
            formHint,
            brand: decodeEntities(data.item_brand || ''),
            source: 'Caseking'
        });
    }
    return { candidates, pages: 1, total: Number((html.match(/searchResults":(\d+)/) || [])[1] || 0) };
}

/* ============================================================
   1FODiscount (1fodiscount.com) - tuiles de recherche paginées
   ============================================================ */

function parseF1odPrice(text) {
    const m = decodeEntities(String(text)).match(/^\s*(\d[\d\s]*)\s*(?:<span[^>]*_decimal[^>]*>\s*([,.]\s*\d{1,2})?[^<]*<\/span>)?/i);
    if (!m) return null;
    const whole = m[1].replace(/\s/g, '');
    const dec = m[2] ? m[2].replace(/[^\d]/g, '').padEnd(2, '0').slice(0, 2) : '00';
    const n = Number(`${whole}.${dec}`);
    return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

function parseF1odTiles(html, base) {
    const out = [];
    const starts = [...html.matchAll(/<div\s+class="\s*productTile(?:\s+[^"]*)?\s*"\s*>/g)].map(m => m.index);
    for (let i = 0; i < starts.length; i++) {
        const block = html.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : Math.min(html.length, starts[i] + 20000));
        const link = block.match(/<a\b[^>]*class='title'[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
            || block.match(/<a\b[^>]*href="([^"]+)"[^>]*class='title'[^>]*>([\s\S]*?)<\/a>/);
        const priceM = block.match(/class='product-tile_buybox_offers_offer_price'>([\s\S]*?)<\/div>/);
        if (!link || !priceM) continue;
        const price = parseF1odPrice(priceM[1]);
        if (!price) continue;
        const title = stripTags(link[2]) || stripTags((link[0].match(/title='voir le produit ([^']+)'/) || [])[1] || '');
        if (!title) continue;
        const stockCls = (block.match(/class=['"][^'"]*\bproduct-tile_stock\b[^'"]*['"]/) || [''])[0];
        const stock = /-inStock\b/.test(stockCls) && !/-rupture\b/.test(stockCls);
        const url = absUrl(base, link[1]);
        if (!url) continue;
        out.push({ title, price, url, stock, image: extractTileImage(block, base, '1fodiscount.com') });
    }
    return out;
}

async function fetchF1odJob(job) {
    const page = await lirePage(job.url);
    if (!page) return null;
    const candidates = parseF1odTiles(page.html, 'https://www.1fodiscount.com').map(c => ({
        ...c,
        categoryHint: job.categoryHint || null,
        source: '1FODiscount'
    }));
    return { candidates, pages: 1 };
}

/* ============================================================
   Infomax (infomaxparis.com) - pages de recherche paginées
   ============================================================ */

function parseInfomaxTiles(html, base) {
    const out = [];
    const re = /<div class="tvproduct-name product-title">\s*<a href="([^"]+)"[^>]*>\s*<h6[^>]*>([\s\S]*?)<\/h6>[\s\S]{0,2500}?<div class="product-price-and-shipping">[\s\S]{0,200}?<span class="price[^"]*">([\s\S]*?)<\/span>/g;
    let m;
    while ((m = re.exec(html))) {
        const price = parsePriceText(m[3]);
        if (!price) continue;
        const title = stripTags(m[2]);
        if (!title) continue;
        const after = html.slice(m.index, Math.min(html.length, m.index + 3600));
        const avail = after.match(/class="min-product--availability">([\s\S]*?)<\/span>/);
        const availTxt = avail ? stripTags(avail[1]) : '';
        const stock = !!avail && /(stock|disponible|dispo)/i.test(availTxt)
            && !/(rupture|épuisé|epuise|indisponible|non disponible|sur commande|précommande|precommande)/i.test(availTxt);
        const url = absUrl(base, m[1]);
        if (!url) continue;
        out.push({ title, price, url, stock, image: extractTileImage(after, base, 'infomaxparis.com') });
    }
    return out;
}

async function fetchInfomaxJob(job) {
    const page = await lirePage(job.url);
    if (!page) return null;
    const candidates = parseInfomaxTiles(page.html, 'https://infomaxparis.com').map(c => ({
        ...c,
        categoryHint: job.categoryHint || null,
        source: 'Infomax'
    }));
    return { candidates, pages: 1 };
}

/* ============================================================
   E.Leclerc (e.leclerc) - cartes produits des pages de recherche
   ============================================================ */

function parseLeclercTiles(html, base) {
    const out = [];
    const re = /<article\b[^>]*data-product-card[^>]*>[\s\S]*?<\/article>/g;
    let m;
    while ((m = re.exec(html))) {
        const clean = decodeEntities(m[0]);
        const linkM = clean.match(/<a\b[^>]*href="([^"]+)"[^>]*data-product-card-title[^>]*title="([^"]*)"/)
            || clean.match(/<a\b[^>]*href="([^"]*\/fp\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/);
        if (!linkM) continue;
        const url = absUrl(base, linkM[1]);
        if (!url) continue;
        const title = stripTags(linkM[2]);
        if (!title) continue;
        const visible = stripTags(clean).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (/\b(rupture|indisponible|epuise|non disponible|bientot de retour|victime de son succes)\b/.test(visible)) continue;
        const pm = clean.match(/class="dttvI"[^>]*>[\s\S]{0,200}?class="eFswq"[^>]*>([\d\s.]+)<\/span>[\s\S]{0,400}?class="ATySU"[^>]*>(\d{1,2})<\/span>/);
        if (!pm) continue;
        const whole = pm[1].replace(/[^\d]/g, '');
        const price = round2(Number(`${whole}.${pm[2].padEnd(2, '0')}`));
        if (!Number.isFinite(price) || price <= 0) continue;
        const sm = clean.match(/data-seller-link="[^"]*"[^>]*title="([^"]+)"/) || clean.match(/title="([^"]+)"[^>]*data-seller-link/);
        const seller = sm ? sm[1].replace(/\s+/g, ' ').trim() : '';
        const image = extractTileImage(clean, base, 'e.leclerc');
        out.push({ title, price, url, stock: true, seller, image });
    }
    return out;
}

async function fetchLeclercJob(job) {
    const page = await lirePage(job.url);
    if (!page) return null;
    const candidates = parseLeclercTiles(page.html, 'https://www.e.leclerc').map(c => ({
        ...c,
        categoryHint: job.categoryHint || null,
        source: 'E.Leclerc'
    }));
    return { candidates, pages: 1 };
}

/* ============================================================
   Alternate.de (alternate.de) - pages de recherche paginées
   ============================================================ */

function parseAlternateDePrice(raw) {
    let t = String(raw).replace(/[^\d.,]/g, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/\.\d{3}$/.test(t)) t = t.replace(/\./g, '');
    const n = parseFloat(t);
    return Number.isFinite(n) && n > 0 ? round2(n) : null;
}

function parseAlternateDeTiles(html, base) {
    const out = [];
    const starts = [...html.matchAll(/<a\b[^>]*class="[^"]*\bproductBox\b[^"]*"[^>]*>/g)];
    for (let i = 0; i < starts.length; i++) {
        const open = starts[i][0];
        const start = starts[i].index;
        const end = i + 1 < starts.length ? starts[i + 1].index : Math.min(html.length, start + 20000);
        const block = html.slice(start, end);
        const hrefM = open.match(/href="([^"]+)"/);
        if (!hrefM) continue;
        const url = absUrl(base, hrefM[1]);
        if (!url) continue;
        const nameM = block.match(/<div class="product-name[^"]*">([\s\S]*?)<\/div>/);
        if (!nameM) continue;
        const subM = block.match(/<span class="product-name-sub">([\s\S]*?)<\/span>/);
        const title = (stripTags(nameM[1]) + ' ' + (subM ? stripTags(subM[1]) : '')).replace(/\s+/g, ' ').trim();
        if (!title || /\b(b-ware|gebraucht|refurbished|vorbestell)/i.test(title)) continue;
        const priceM = block.match(/<span class="price[^"]*">\s*(?:€\s*)?([\d.,\s]+)\s*€?/);
        const price = priceM ? parseAlternateDePrice(priceM[1]) : null;
        if (!price) continue;
        const diM = block.match(/class="col-auto delivery-info[^"]*">([\s\S]*?)<\/div>/);
        const diTxt = diM ? stripTags(diM[1]) : '';
        const stock = !!diTxt && /(sofort verfügbar|auf lager|lagernd|lieferbar in|wenige stück)/i.test(diTxt)
            && !/(nicht verfügbar|nicht lieferbar|ausverkauft|derzeit nicht|momentan nicht|vorbestell|nicht auf lager)/i.test(diTxt);
        out.push({ title, price, url, stock, image: extractTileImage(block, base, 'alternate.de') });
    }
    return out;
}

async function fetchAlternateDeJob(job) {
    const page = await lirePage(job.url);
    if (!page) return null;
    const candidates = parseAlternateDeTiles(page.html, 'https://www.alternate.de').map(c => ({
        ...c,
        categoryHint: job.categoryHint || null,
        source: 'Alternate.de'
    }));
    return { candidates, pages: 1 };
}

/* ============================================================
   PcComponentes (pccomponentes.com) - JSON-LD ItemList des pages catégorie
   ============================================================ */

function parsePcComponentesTiles(html, base) {
    const out = [];
    const scripts = [...String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)];
    for (const m of scripts) {
        let data;
        try { data = JSON.parse(m[1].trim()); } catch { continue; }
        const nodes = Array.isArray(data) ? data : [data];
        for (const node of nodes) {
            if (!node || node['@type'] !== 'ItemList' || !Array.isArray(node.itemListElement)) continue;
            for (const entry of node.itemListElement) {
                const item = entry && entry.item;
                if (!item || item['@type'] !== 'Product') continue;
                const title = String(item.name || '').replace(/\s+/g, ' ').trim();
                if (!title) continue;
                const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
                if (!offer) continue;
                const price = round2(Number(offer.price));
                if (!Number.isFinite(price) || price <= 0) continue;
                if (offer.priceCurrency && String(offer.priceCurrency).toUpperCase() !== 'EUR') continue;
                const avail = String(offer.availability || '');
                const stock = /inStock|limitedAvailability/i.test(avail) && !/outOfStock|soldOut|preOrder|backOrder/i.test(avail);
                const url = absUrl(base, item.url || '');
                if (!url) continue;
                const rawImage = Array.isArray(item.image) ? item.image[0] : (item.image && typeof item.image === 'object' ? item.image.url : item.image);
                const image = typeof rawImage === 'string' && /^https?:\/\//i.test(rawImage) ? rawImage : '';
                const seller = offer.seller && typeof offer.seller === 'object' ? String(offer.seller.name || '') : '';
                out.push({ title, price, url, stock, image, seller });
            }
        }
    }
    return out;
}

async function fetchPcComponentesJob(job) {
    const page = await lirePage(job.url);
    if (!page) return null;
    const candidates = parsePcComponentesTiles(page.html, 'https://www.pccomponentes.com').map(c => ({
        ...c,
        categoryHint: job.categoryHint || null,
        source: 'PcComponentes'
    }));
    return { candidates, pages: 1 };
}

/* ============================================================
   File de pages à parcourir
   ============================================================ */

// [recherche, nombre de pages] - requêtes ciblées pour élargir les références accessibles.
const CASEKING_EXTRA_PLANS = [
    ['Prozessor', 12], ['AMD Ryzen', 8], ['Intel Core', 8], ['Ryzen 7', 3], ['Ryzen 5', 3], ['Core Ultra', 3],
    ['CPU Luftkühler', 8], ['Luftkühlung', 6], ['Thermalright', 3], ['Noctua', 4], ['Arctic Kühler', 2], ['be quiet Kühler', 3], ['DeepCool Kühler', 3], ['Cooler Master Kühler', 2], ['Scythe', 2], ['Alpenföhn', 2], ['ID-Cooling', 2],
    ['RX 9070', 2], ['RTX 5070 Ti', 3], ['RTX 5060 Ti', 3], ['RTX 3050', 2], ['RTX 4060', 2], ['RX 7800', 2], ['Arc B570', 1],
    ['DDR5 48GB', 2], ['DDR5 96GB', 2], ['DDR5 24GB', 2], ['DDR4 8GB', 3], ['DDR4 64GB', 2],
    ['SSD 500GB', 3], ['SSD 250GB', 2], ['M.2 SSD 4TB', 2], ['M.2 SSD 2TB', 4],
    ['ASUS Grafikkarte', 4], ['MSI Grafikkarte', 4], ['Gigabyte Grafikkarte', 4], ['Palit Grafikkarte', 3], ['Zotac Grafikkarte', 3], ['Inno3D Grafikkarte', 3], ['Gainward Grafikkarte', 2], ['Sapphire Grafikkarte', 3], ['XFX Grafikkarte', 3], ['PowerColor Grafikkarte', 3], ['ASRock Grafikkarte', 3],
    ['MSI Netzteil', 2], ['ASUS Netzteil', 2], ['Gigabyte Netzteil', 2], ['Corsair Netzteil', 2], ['be quiet Netzteil', 2], ['Seasonic Netzteil', 2], ['SilverStone Netzteil', 2], ['Thermaltake Netzteil', 2],
    // Deuxième vague : cartes mères, cartes graphiques, mémoire, boîtiers, refroidissement et alimentations
    ['B650E', 3], ['X870E', 3], ['X670E', 3], ['B840', 2], ['Z690', 3], ['B660', 3], ['X570', 3], ['B450', 2], ['A520', 2], ['H610M', 2], ['B760M', 3], ['B650M', 3],
    ['RTX 2080', 2], ['RTX 3080', 2], ['RTX 3070', 2], ['RTX 3050 6GB', 2], ['RX 6700 XT', 2], ['RX 6800', 2], ['RX 7700 XT', 2], ['RX 9070 XT', 3], ['Arc A750', 1], ['Arc A580', 1],
    ['DDR5 6000', 4], ['DDR5 5600', 3], ['DDR5 6400', 3], ['DDR4 3200', 4], ['DDR4 3600', 3],
    ['Netzteil 550W', 2], ['Netzteil 600W', 2], ['Netzteil 700W', 2], ['Netzteil 800W', 2], ['Netzteil 1200W', 2], ['Netzteil 1300W', 1], ['Netzteil 1600W', 1],
    ['ADATA Netzteil', 2], ['XPG Pylon', 1], ['XPG Core Reactor', 1], ['XPG Kyber', 1], ['XPG Probe', 1],
    ['M.2 SSD 1TB', 3], ['M.2 SSD 500GB', 2], ['SSD 8TB', 1],
    ['Hyte Gehäuse', 2], ['Zalman Gehäuse', 2], ['Sharkoon Gehäuse', 2], ['Kolink Gehäuse', 2], ['Chieftec Gehäuse', 1], ['Gehäuse Weiß', 4], ['Gehäuse Schwarz', 3],
    ['Corsair CPU Kühler', 3], ['Lian Li CPU Kühler', 3], ['MSI CPU Kühler', 2], ['Cooler Master CPU Kühler', 3], ['Alphacool', 4], ['EK Water Blocks', 3], ['Bitspower', 2], ['Scythe Kühler', 2], ['Thermalright Kühler', 3], ['ID-Cooling', 2], ['Endorfy Kühler', 2], ['Wasserkühlung', 45]
];

// [recherche, nombre de pages, catégorie indicative]
const CASEKING_PLANS = [
    ['Mainboard', 62], ['Grafikkarte', 41], ['M.2 SSD', 29], ['NVMe SSD', 20], ['SSD', 15], ['SATA SSD', 15],
    ['Gehäuse', 20], ['Midi-Tower', 12], ['Mini-ITX Gehäuse', 13], ['Big-Tower', 2],
    ['Netzteil', 8], ['CPU Kühler', 7], ['AiO', 10], ['Wasserkühlung 360', 20], ['Wasserkühlung 240', 7], ['Wasserkühlung 280', 5], ['Wasserkühlung 420', 5],
    ['DDR5', 8], ['DDR4', 1], ['DDR5 32GB', 8], ['DDR5 16GB', 17], ['DDR5 64GB', 4], ['DDR4 16GB', 8], ['DDR4 32GB', 2], ['SODIMM DDR5', 6], ['SODIMM DDR4', 6],
    ['B650', 4], ['B850', 4], ['X870', 4], ['B860', 2], ['B760', 2], ['B550', 1], ['Z890', 2], ['X670', 4], ['A620', 4], ['H610', 1], ['Z790', 2],
    ['RTX 5090', 2], ['RTX 5080', 3], ['RTX 5070', 2], ['RTX 5060', 2], ['RTX 4090', 3], ['RTX 4080', 2], ['RTX 4070', 2], ['RTX 3060', 1], ['RX 9060', 2], ['RX 7600', 1], ['Arc B580', 1],
    ['Netzteil 750W', 2], ['Netzteil 850W', 2], ['Netzteil 650W', 2], ['Netzteil 1000W', 1], ['SSD 2TB', 6], ['SSD 1TB', 4], ['SSD 4TB', 4],
    ['ASUS Mainboard', 4], ['MSI Mainboard', 4], ['Gigabyte Mainboard', 4], ['ASRock Mainboard', 4],
    ['Corsair DDR5', 3], ['G.Skill DDR5', 3], ['Kingston DDR5', 3], ['Patriot DDR5', 2], ['Team Group DDR5', 2], ['V-Color DDR5', 2],
    ['Samsung SSD', 3], ['Crucial SSD', 3], ['WD SSD', 3], ['Kingston SSD', 3], ['Lexar SSD', 3], ['Corsair SSD', 2], ['SanDisk SSD', 2], ['Seagate SSD', 2], ['MSI SSD', 2], ['Patriot SSD', 2], ['Silicon Power SSD', 2], ['Kioxia SSD', 2],
    ['be quiet Netzteil', 3], ['Corsair Netzteil', 3], ['MSI Netzteil', 3], ['Seasonic Netzteil', 3], ['ASUS Netzteil', 2], ['Lian Li Netzteil', 2], ['SilverStone Netzteil', 2], ['Montech Netzteil', 2], ['Cooler Master Netzteil', 2], ['Thermaltake Netzteil', 2], ['FSP Netzteil', 2], ['XPG Netzteil', 2], ['Kolink Netzteil', 2], ['NZXT Netzteil', 2], ['Gigabyte Netzteil', 2],
    ['Lian Li Gehäuse', 4], ['Corsair Gehäuse', 4], ['Fractal Gehäuse', 4], ['NZXT Gehäuse', 3], ['be quiet Gehäuse', 3], ['Montech Gehäuse', 3], ['Phanteks Gehäuse', 3], ['ASUS Gehäuse', 3], ['MSI Gehäuse', 3], ['Cooler Master Gehäuse', 3], ['Thermaltake Gehäuse', 3], ['Antec Gehäuse', 2], ['Jonsbo Gehäuse', 2],
    ['Noctua CPU Kühler', 2], ['Arctic AiO', 3], ['Corsair AiO', 3], ['Lian Li AiO', 3], ['NZXT AiO', 2], ['Thermalright AiO', 2], ['DeepCool AiO', 2], ['be quiet AiO', 2], ['Cooler Master AiO', 2], ['ASUS AiO', 2],
    ...CASEKING_EXTRA_PLANS
];

const F1OD_PLANS = [
    ['carte graphique', 12, 'gpu'], ['RTX 5060', 4, 'gpu'], ['RTX 5070', 3, 'gpu'], ['RTX 5080', 2, 'gpu'], ['RTX 5090', 2, 'gpu'], ['RTX 4060', 3, 'gpu'], ['RTX 3060', 3, 'gpu'], ['RX 9070', 2, 'gpu'], ['RX 7800', 2, 'gpu'], ['RX 7600', 2, 'gpu'],
    ['SSD', 12, 'storage'], ['SSD NVMe', 8, 'storage'], ['SSD 1 To', 6, 'storage'], ['SSD 2 To', 5, 'storage'],
    ['DDR5', 12, 'ram'], ['DDR4', 7, 'ram'], ['DDR5 6000', 6, 'ram'], ['DDR5 32 Go', 6, 'ram'],
    ['carte mère', 12, 'motherboard'], ['alimentation', 12, 'psu'], ['alimentation ADATA', 2, 'psu'], ['alimentation XPG', 2, 'psu'], ['boîtier', 12, 'case'], ['ventirad', 8, 'cooling'], ['watercooling', 12, 'cooling'], ['processeur', 12, 'cpu'],
    ['processeur AMD Ryzen', 6, 'cpu'], ['processeur Intel Core', 6, 'cpu']
];

const INFOMAX_PLANS = [
    ['carte graphique', 35, 'gpu'], ['RTX 5060', 4, 'gpu'], ['RTX 5070', 4, 'gpu'], ['RTX 4060', 4, 'gpu'], ['RTX 3060', 4, 'gpu'], ['RX 9070', 3, 'gpu'], ['RX 7800', 3, 'gpu'], ['RX 7600', 3, 'gpu'],
    ['DDR5', 15, 'ram'], ['DDR4', 6, 'ram'], ['carte mere', 23, 'motherboard'], ['alimentation', 22, 'psu'], ['boitier', 19, 'case'], ['ventirad', 4, 'cooling'], ['watercooling', 9, 'cooling'], ['processeur', 16, 'cpu'], ['SSD', 8, 'storage'],
    ...['ASUS', 'MSI', 'Gigabyte', 'ASRock', 'Zotac', 'Palit', 'Gainward', 'Inno3D', 'PNY', 'Sapphire', 'XFX', 'PowerColor'].map(b => [`carte graphique ${b}`, 2, 'gpu']),
    ...['ASUS', 'MSI', 'Gigabyte', 'ASRock', 'Biostar'].map(b => [`carte mere ${b}`, 4, 'motherboard']),
    ['carte mere B650', 3, 'motherboard'], ['carte mere B850', 3, 'motherboard'], ['carte mere B760', 3, 'motherboard'], ['carte mere B550', 3, 'motherboard'], ['carte mere X870', 2, 'motherboard'],
    ['SSD 1 To', 3, 'storage'], ['SSD 2 To', 3, 'storage'], ['alimentation 750W', 4, 'psu'], ['alimentation 850W', 4, 'psu'], ['alimentation ADATA', 2, 'psu'], ['alimentation XPG', 2, 'psu'], ['boitier ATX', 4, 'case'], ['boitier mini ITX', 2, 'case'], ['watercooling 360', 4, 'cooling'],
    ...['Samsung', 'Crucial', 'WD', 'Kingston', 'Lexar', 'Corsair', 'SanDisk', 'Seagate', 'MSI', 'Patriot', 'Silicon Power', 'Kioxia', 'PNY', 'TeamGroup'].map(b => [`SSD ${b}`, 2, 'storage']),
    ['processeur AMD Ryzen', 4, 'cpu'], ['processeur Intel Core', 4, 'cpu']
];

// PcComponentes : pages catégorie en JSON-LD (40 produits par page), prix TTC en euros.
// [chemin, nombre de pages, catégorie indicative]
const PCC_PLANS = [
    ['tarjetas-graficas', 13, 'gpu'],
    ['categorias/procesadores', 9, 'cpu'],
    ['categorias/placas-base', 20, 'motherboard'],
    ['categorias/memorias-ram/dimm', 37, 'ram'],
    ['categorias/discos-duros', 35, 'storage'],
    ['categorias/fuentes-alimentacion', 30, 'psu'],
    ['categorias/cajas-pc', 40, 'case'],
    ['categorias/refrigeracion-liquida/kits-de-refrigeracion-liquida', 25, 'cooling']
];

const alt = (hint, items) => items.map(([q, p]) => [q, p, hint]);
const ALTERNATE_DE_PLANS = [
    ...alt('gpu', [['Grafikkarte', 17], ['RTX 5090', 2], ['RTX 5080', 3], ['RTX 5070 Ti', 3], ['RTX 5070', 3], ['RTX 5060 Ti', 3], ['RTX 5060', 4], ['RTX 4060', 3], ['RTX 3060', 2], ['RX 9070', 3], ['RX 9060', 3], ['RX 7800', 2], ['RX 7600', 2], ['ASUS Grafikkarte', 3], ['MSI Grafikkarte', 3], ['Gigabyte Grafikkarte', 3], ['Sapphire Grafikkarte', 2], ['Palit Grafikkarte', 2], ['Zotac Grafikkarte', 2]]),
    ...alt('motherboard', [['Mainboard', 23], ['B650', 4], ['B850', 3], ['B550', 4], ['X870', 3], ['B760', 4], ['Z790', 3], ['Z890', 3], ['B860', 2], ['A620', 2], ['H610', 2], ['ASUS Mainboard', 4], ['MSI Mainboard', 4], ['Gigabyte Mainboard', 3], ['ASRock Mainboard', 3]]),
    ...alt('ram', [['DDR5', 38], ['DDR4', 18], ['Arbeitsspeicher', 15], ['DDR5 32GB', 6], ['DDR5 16GB', 6], ['DDR4 16GB', 5], ['DDR4 32GB', 4]]),
    ...alt('storage', [['SSD', 26], ['M.2 SSD', 12], ['SATA SSD', 8], ['Samsung SSD', 5], ['Crucial SSD', 5], ['WD SSD', 5], ['Kingston SSD', 5], ['Lexar SSD', 4], ['Seagate SSD', 4], ['SanDisk SSD', 3]]),
    ...alt('cpu', [['Prozessor', 20], ['Ryzen 5', 4], ['Ryzen 7', 4], ['Ryzen 9', 3], ['Core i5', 4], ['Core i7', 4], ['Core Ultra', 3]]),
    ...alt('psu', [['Netzteil', 26], ['be quiet Netzteil', 4], ['Corsair Netzteil', 4], ['Seasonic Netzteil', 4], ['MSI Netzteil', 4], ['ASUS Netzteil', 3], ['Thermaltake Netzteil', 3], ['Montech Netzteil', 3], ['Gigabyte Netzteil', 3], ['ADATA Netzteil', 2], ['XPG Netzteil', 2]]),
    ...alt('case', [['Gehäuse', 42], ['Mini-ITX Gehäuse', 8], ['Mid-Tower', 12], ['Lian Li Gehäuse', 4], ['Fractal Gehäuse', 4], ['Corsair Gehäuse', 4], ['NZXT Gehäuse', 3], ['be quiet Gehäuse', 3], ['Montech Gehäuse', 3], ['Phanteks Gehäuse', 3], ['MSI Gehäuse', 3]]),
    ...alt('cooling', [['CPU Kühler', 22], ['Wasserkühlung', 35], ['Luftkühler', 12], ['Arctic Kühler', 4], ['Corsair Kühler', 4], ['Lian Li Kühler', 4], ['NZXT Kühler', 3], ['Thermalright Kühler', 3], ['Noctua Kühler', 3], ['be quiet Kühler', 3], ['DeepCool Kühler', 3]])
];

const lec = (hint, items) => items.map(([q, p]) => [q, p, hint]);
const LECLERC_PLANS = [
    ...lec('gpu', [['RTX 5090', 3], ['RTX 5080', 5], ['RTX 5070 Ti', 6], ['RTX 5070', 6], ['RTX 5060 Ti', 6], ['RTX 5060', 6], ['RTX 4090', 3], ['RTX 4080', 3], ['RTX 4070', 4], ['RTX 4060', 4], ['RTX 3060', 4], ['RTX 3050', 3], ['RX 9070', 5], ['RX 9060', 5], ['RX 7900', 2], ['RX 7800', 3], ['RX 7600', 3], ['RX 6750', 2]]),
    ...lec('cpu', [['Ryzen 5', 3], ['Ryzen 7', 3], ['Ryzen 9', 2], ['Core i5', 3], ['Core i7', 3], ['Core Ultra', 2]]),
    ...lec('motherboard', [['B650', 8], ['B850', 6], ['B550', 8], ['A620', 5], ['X870', 5], ['B760', 8], ['Z790', 6], ['Z890', 6], ['B860', 5], ['H610', 5], ['carte mère ASUS', 10], ['carte mère MSI', 8], ['carte mère Gigabyte', 8], ['carte mère ASRock', 6], ['B660', 5], ['B450', 5], ['X670', 4], ['X570', 4], ['H510', 4], ['B650M', 5], ['B760M', 5]]),
    ...lec('ram', [['DDR5', 20], ['DDR4', 12], ['barrette mémoire', 15], ['DDR5 6000', 12], ['DDR5 5600', 8], ['DDR5 6400', 6], ['DDR5 32 Go', 8], ['DDR5 16 Go', 8], ['DDR4 3200', 8], ['DDR4 3600', 6], ['DDR4 16 Go', 6], ['mémoire PC', 10], ['RAM DDR5', 8], ['Corsair Vengeance', 10], ['Kingston Fury', 10], ['G.Skill', 8], ['Patriot Viper', 6], ['TeamGroup', 5], ['XPG', 5], ['Crucial Pro', 4]]),
    ...lec('storage', [['SSD', 25], ['SSD NVMe', 12], ['SSD 1 To', 10], ['SSD 2 To', 10], ['SSD 4 To', 6], ['SSD Samsung', 8], ['SSD Crucial', 6], ['SSD Kingston', 6], ['SSD WD', 6], ['SSD Lexar', 5], ['SSD Corsair', 4], ['SSD Seagate', 4], ['SSD SanDisk', 4], ['SSD PNY', 4], ['SSD Teamgroup', 4], ['SSD Patriot', 4], ['SSD Kioxia', 3], ['SSD 500 Go', 5]]),
    ...lec('psu', [['alimentation 650W', 6], ['alimentation 750W', 8], ['alimentation 850W', 8], ['alimentation 1000W', 6], ['alimentation 1200W', 4], ['alimentation modulaire', 8], ['alimentation Corsair', 4], ['alimentation MSI', 4], ['alimentation be quiet', 4], ['alimentation Seasonic', 4], ['alimentation ASUS', 3], ['alimentation Thermaltake', 4], ['alimentation Cooler Master', 3], ['alimentation Silverstone', 3], ['alimentation Montech', 3], ['alimentation Gigabyte', 3]]),
    ...lec('case', [['boîtier PC', 15], ['boitier PC', 8], ['boîtier ATX', 5], ['boîtier mini ITX', 5], ['boîtier micro ATX', 5], ['boîtier Corsair', 8], ['boîtier Lian Li', 8], ['boîtier Fractal', 6], ['boîtier NZXT', 5], ['boîtier be quiet', 5], ['boîtier Montech', 5], ['boîtier MSI', 5], ['boîtier ASUS', 5], ['boîtier Cooler Master', 5], ['boîtier Thermaltake', 5], ['boîtier Phanteks', 4], ['boîtier Jonsbo', 4], ['boîtier Antec', 4], ['boîtier Kolink', 3], ['boîtier Sharkoon', 3]]),
    ...lec('cooling', [['ventirad', 12], ['ventirad CPU', 8], ['watercooling', 15], ['AIO', 10], ['watercooling Corsair', 5], ['watercooling NZXT', 4], ['watercooling Lian Li', 5], ['watercooling Arctic', 4], ['watercooling Thermalright', 4], ['watercooling DeepCool', 4], ['watercooling ASUS', 4], ['ventirad Thermalright', 5], ['ventirad be quiet', 4], ['ventirad Noctua', 5], ['ventirad DeepCool', 4], ['ventirad Arctic', 4], ['ventirad Cooler Master', 3], ['ventirad Scythe', 3]])
];

let cachedJobs = null;

export function buildBulkJobs() {
    if (cachedJobs) return cachedJobs;
    const jobs = [];
    for (const [query, pages, hint] of ALTERNATE_DE_PLANS) {
        for (let page = 1; page <= pages; page++) {
            jobs.push({
                source: 'Alternate.de',
                query,
                page,
                url: `https://www.alternate.de/listing.xhtml?q=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ''}`,
                categoryHint: hint
            });
        }
    }
    // E.Leclerc retiré : ses offres marketplace n'ont pas de lien direct vers une page d'achat du vendeur.
    for (const [query, pages] of CASEKING_PLANS) {
        for (let page = 1; page <= pages; page++) {
            jobs.push({
                source: 'Caseking',
                query,
                page,
                url: `${CASEKING_BASE}/search?q=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ''}`,
                categoryHint: null
            });
        }
    }
    for (const [query, pages, hint] of F1OD_PLANS) {
        for (let page = 1; page <= pages; page++) {
            jobs.push({
                source: '1FODiscount',
                query,
                page,
                url: `https://www.1fodiscount.com/search-${encodeURIComponent(query)}/${page > 1 ? `?o=${page}pe48` : ''}`,
                categoryHint: hint
            });
        }
    }
    for (const [query, pages, hint] of INFOMAX_PLANS) {
        for (let page = 1; page <= pages; page++) {
            jobs.push({
                source: 'Infomax',
                query,
                page,
                url: `https://infomaxparis.com/fr/recherche?controller=search&s=${encodeURIComponent(query)}&page=${page}`,
                categoryHint: hint
            });
        }
    }
    for (const [path, pages, hint] of PCC_PLANS) {
        for (let page = 1; page <= pages; page++) {
            jobs.push({
                source: 'PcComponentes',
                query: path,
                page,
                url: `https://www.pccomponentes.com/${path}${page > 1 ? `?page=${page}` : ''}`,
                categoryHint: hint
            });
        }
    }
    // Entrelace les sources : Alternate.de est limité en débit (pagination lente),
    // les autres boutiques progressent pendant les pauses.
    const order = ['Alternate.de', 'Caseking', 'PcComponentes', '1FODiscount', 'Infomax'];
    const queues = new Map(order.map(s => [s, []]));
    for (const job of jobs) queues.get(job.source).push(job);
    const mixed = [];
    while (order.some(s => queues.get(s).length)) {
        for (const s of order) {
            const q = queues.get(s);
            if (q.length) mixed.push(q.shift());
        }
    }
    cachedJobs = mixed;
    return mixed;
}

export async function fetchBulkJob(job) {
    if (!job || !job.url) return null;
    if (job.source === 'Caseking') return fetchCasekingJob(job);
    if (job.source === '1FODiscount') return fetchF1odJob(job);
    if (job.source === 'Infomax') return fetchInfomaxJob(job);
    if (job.source === 'Alternate.de') return fetchAlternateDeJob(job);
    if (job.source === 'PcComponentes') return fetchPcComponentesJob(job);
    return null;
}

export const BULK_MERCHANTS = new Set(['Caseking', '1FODiscount', 'Infomax', 'Alternate.de', 'PcComponentes']);
