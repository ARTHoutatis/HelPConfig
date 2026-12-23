// Contrôle SEO, accessibilité de base et style après build : bun scripts/check-seo.mjs (ou node)
// Le script lit uniquement dist/ et le code source : il ne modifie aucun fichier.
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
let errors = 0;
let warnings = 0;
const ok = msg => console.log('OK   ' + msg);
const warn = msg => { warnings++; console.log('AVERTISSEMENT ' + msg); };
const fail = msg => { errors++; console.log('ERREUR ' + msg); };

const readIf = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const decode = text => String(text || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
const metaContent = (html, attr, key) => {
    const re = new RegExp(`<meta[^>]+${attr}=["']${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`, 'i');
    const tag = (html.match(re) || [''])[0];
    const m = tag.match(/content=["']([^"']*)["']/i);
    return m ? decode(m[1]) : '';
};

/* ---------- Fichiers publics attendus dans dist/ ---------- */

const PUBLIC_FILES = ['robots.txt', 'sitemap.xml', 'og-image.png', 'index.html', 'documentation.html', 'configurateur.html', 'news.html', '404.html'];
for (const file of PUBLIC_FILES) {
    if (existsSync(path.join(DIST, file))) ok(`dist/${file} présent`);
    else fail(`dist/${file} absent`);
}

const REQUIRED_PAGES = ['index.html', 'documentation.html', 'configurateur.html', 'news.html'];
const OPTIONAL_PAGES = ['mentions-legales.html', 'confidentialite.html', 'a-propos.html'];
for (const page of OPTIONAL_PAGES) {
    if (existsSync(path.join(DIST, page))) ok(`dist/${page} présent`);
    else warn(`dist/${page} absent (page légale pas encore générée)`);
}

/* ---------- Image de partage : vraie image PNG 1200 x 630 ---------- */

const ogFile = path.join(DIST, 'og-image.png');
if (existsSync(ogFile)) {
    const buf = readFileSync(ogFile);
    const isPng = buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
    if (!isPng) fail('dist/og-image.png n\'est pas un PNG valide');
    else {
        const width = buf.readUInt32BE(16);
        const height = buf.readUInt32BE(20);
        if (width === 1200 && height === 630) ok(`dist/og-image.png : PNG ${width} x ${height}`);
        else fail(`dist/og-image.png : dimensions ${width} x ${height} au lieu de 1200 x 630`);
        if (buf.length < 10_000) warn(`dist/og-image.png très léger (${buf.length} octets)`);
    }
}

/* ---------- Contrôles par page ---------- */

const seenTitles = new Map();
const seenDescriptions = new Map();
const seenCanonicals = new Map();

for (const page of [...REQUIRED_PAGES, ...OPTIONAL_PAGES]) {
    const file = path.join(DIST, page);
    if (!existsSync(file)) continue;
    const html = readFileSync(file, 'utf8');

    // Langue, encodage, viewport
    if (/<html[^>]+lang=["']fr["']/i.test(html)) ok(`${page} langue fr`);
    else fail(`${page} sans lang="fr"`);
    if (/<meta charset=["']?utf-8["']?/i.test(html)) ok(`${page} charset utf-8`);
    else fail(`${page} sans charset utf-8`);
    if (/<meta[^>]+name=["']viewport["'][^>]+content=["'][^"']*width=device-width/i.test(html)) ok(`${page} viewport mobile`);
    else fail(`${page} sans viewport mobile`);

    // Titre : présent, longueur correcte, unique
    const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    if (!title) fail(`${page} sans <title>`);
    else {
        if (title.length < 10 || title.length > 80) warn(`${page} titre de ${title.length} caractères (conseillé : 10 à 80)`);
        else ok(`${page} titre (${title.length} caractères)`);
        if (seenTitles.has(title)) fail(`${page} titre identique à ${seenTitles.get(title)}`);
        else seenTitles.set(title, page);
    }

    // Description : présente, longueur correcte, unique
    const desc = metaContent(html, 'name', 'description');
    if (!desc) fail(`${page} sans meta description`);
    else {
        if (desc.length < 50 || desc.length > 320) warn(`${page} description de ${desc.length} caractères (conseillé : 50 à 320)`);
        else ok(`${page} description (${desc.length} caractères)`);
        if (seenDescriptions.has(desc)) fail(`${page} description identique à ${seenDescriptions.get(desc)}`);
        else seenDescriptions.set(desc, page);
    }

    // Canonical et og:url : URL absolue https, cohérente et unique
    const canonical = (html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || [])[1] || '';
    const ogUrl = metaContent(html, 'property', 'og:url');
    if (!/^https?:\/\/[^"']+/.test(canonical)) fail(`${page} sans canonical absolu`);
    else if (/^http:\/\//.test(canonical)) fail(`${page} canonical en http au lieu de https`);
    else ok(`${page} canonical (${canonical})`);
    if (!ogUrl) fail(`${page} sans og:url`);
    else if (canonical && ogUrl !== canonical) fail(`${page} og:url différent du canonical`);
    else ok(`${page} og:url = canonical`);
    if (canonical) {
        if (seenCanonicals.has(canonical)) fail(`${page} canonical identique à ${seenCanonicals.get(canonical)}`);
        else seenCanonicals.set(canonical, page);
    }

    // Balises de partage
    const shareChecks = [
        ['og:title', metaContent(html, 'property', 'og:title')],
        ['og:description', metaContent(html, 'property', 'og:description')],
        ['og:image', metaContent(html, 'property', 'og:image')],
        ['twitter:title', metaContent(html, 'name', 'twitter:title')],
        ['twitter:description', metaContent(html, 'name', 'twitter:description')],
        ['twitter:image', metaContent(html, 'name', 'twitter:image')]
    ];
    for (const [label, value] of shareChecks) {
        if (!value) fail(`${page} sans ${label}`);
        else if ((label === 'og:image' || label === 'twitter:image') && !/^https?:\/\/.+\.(png|jpe?g|webp)$/i.test(value)) fail(`${page} ${label} n'est pas une URL d'image absolue`);
    }
    if (shareChecks.filter(([, value]) => value).length === shareChecks.length) ok(`${page} balises de partage complètes`);
    const ogType = metaContent(html, 'property', 'og:type');
    if (ogType === 'website') ok(`${page} og:type website`);
    else warn(`${page} og:type manquant ou inhabituel (${ogType || 'aucun'})`);

    // Image de partage réellement présente dans dist/
    const ogImage = metaContent(html, 'property', 'og:image');
    if (ogImage) {
        try {
            const pathname = new URL(ogImage).pathname.replace(/^\//, '');
            if (pathname && existsSync(path.join(DIST, pathname))) ok(`${page} og:image existe dans dist/`);
            else warn(`${page} og:image introuvable dans dist/ (${pathname})`);
        } catch { fail(`${page} og:image n'est pas une URL valide`); }
    }

    // URL du site remplacée au build
    if (!html.includes('__SITE_URL__')) ok(`${page} URL de site remplacée`);
    else fail(`${page} contient encore __SITE_URL__`);

    // Un seul titre h1, pas d'identifiant dupliqué
    const h1Count = (html.match(/<h1\b/gi) || []).length;
    if (h1Count === 1) ok(`${page} un seul h1`);
    else fail(`${page} : ${h1Count} balise(s) h1 (il en faut exactement 1)`);
    const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]);
    const dupIds = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (dupIds.length) fail(`${page} identifiant(s) dupliqué(s) : ${dupIds.slice(0, 5).join(', ')}`);
    else ok(`${page} aucun identifiant dupliqué`);

    // Images sans texte alternatif (hors décorations déjà marquées aria-hidden)
    const imgs = html.match(/<img\b[^>]*>/gi) || [];
    const noAlt = imgs.filter(tag => !/\balt=/.test(tag));
    if (noAlt.length) warn(`${page} : ${noAlt.length} image(s) sans attribut alt`);
    else ok(`${page} images avec attribut alt`);

    // JSON-LD : JSON valide et contexte schema.org
    const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    if (!blocks.length) fail(`${page} sans JSON-LD`);
    else {
        let valid = true;
        const types = [];
        for (const b of blocks) {
            try {
                const data = JSON.parse(b[1]);
                const nodes = Array.isArray(data) ? data : (Array.isArray(data['@graph']) ? data['@graph'] : [data]);
                for (const node of nodes) {
                    if (!node || typeof node !== 'object') continue;
                    if (node['@context'] && !/schema\.org/i.test(String(node['@context']))) warn(`${page} JSON-LD avec un contexte non schema.org`);
                    const type = node['@type'];
                    if (Array.isArray(type)) types.push(...type); else if (type) types.push(type);
                }
            } catch { valid = false; }
        }
        if (!valid) fail(`${page} JSON-LD invalide`);
        else {
            ok(`${page} JSON-LD valide (${blocks.length})`);
            const uniqueTypes = [...new Set(types)];
            if (!uniqueTypes.length) warn(`${page} JSON-LD sans @type`);
            else ok(`${page} types JSON-LD : ${uniqueTypes.slice(0, 8).join(', ')}${uniqueTypes.length > 8 ? '…' : ''}`);
        }
    }
}

/* ---------- Page 404 : présente, noindex ---------- */

const notFound = readIf(path.join(DIST, '404.html'));
if (notFound) {
    if (/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(notFound)) ok('404.html noindex');
    else warn('404.html sans meta robots noindex');
}

/* ---------- robots.txt et sitemap.xml ---------- */

const robots = readIf(path.join(DIST, 'robots.txt'));
let siteHost = '';
if (!robots) fail('robots.txt absent');
else {
    if (/^User-agent:\s*\*/im.test(robots)) ok('robots.txt : règle User-agent');
    else warn('robots.txt sans règle User-agent: *');
    if (/^Disallow:\s*\/\s*$/im.test(robots)) fail('robots.txt bloque tout le site (Disallow: /)');
    const sm = robots.match(/Sitemap:\s*(https?:\/\/\S+)\/sitemap\.xml/i);
    if (sm) {
        if (/^https:\/\//i.test(sm[1])) ok(`robots.txt pointe vers le sitemap (${sm[1]}/sitemap.xml)`);
        else fail('robots.txt : sitemap en http au lieu de https');
        try { siteHost = new URL(sm[1]).host; } catch { /* ignoré */ }
    } else fail('robots.txt sans Sitemap valide');
}

const sitemap = readIf(path.join(DIST, 'sitemap.xml'));
if (!sitemap) fail('sitemap.xml absent');
else {
    const urls = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => m[1]);
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
    if (locs.length >= 4 && locs.every(u => /^https?:\/\//.test(u))) ok(`sitemap.xml : ${locs.length} URL`);
    else fail('sitemap.xml incomplet');
    if (urls.length !== locs.length) warn(`sitemap.xml : ${urls.length} bloc(s) <url> pour ${locs.length} <loc>`);
    if (locs.some(u => /^http:\/\//.test(u))) fail('sitemap.xml contient une URL en http');
    if (new Set(locs).size !== locs.length) fail('sitemap.xml contient des URL en double');
    if (siteHost) {
        const otherHost = locs.find(u => { try { return new URL(u).host !== siteHost; } catch { return true; } });
        if (otherHost) fail(`sitemap.xml : domaine différent de robots.txt (${otherHost})`);
        else ok('sitemap.xml et robots.txt sur le même domaine');
    }
    for (const loc of locs) {
        let pathname = '';
        try { pathname = new URL(loc).pathname; } catch { fail(`sitemap.xml : URL invalide ${loc}`); continue; }
        const target = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
        if (!existsSync(path.join(DIST, target))) warn(`sitemap.xml : ${loc} ne correspond à aucun fichier dist/`);
    }
    for (const page of REQUIRED_PAGES) {
        const need = page === 'index.html' ? /<loc>https?:\/\/[^<]+\/<\/loc>/ : new RegExp(`<loc>https?://[^<]+/${page.replace('.', '\\.')}</loc>`);
        if (!need.test(sitemap)) fail(`sitemap.xml ne liste pas ${page}`);
    }
    const lastmods = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map(m => m[1].trim());
    const badDate = lastmods.find(d => Number.isNaN(Date.parse(d)));
    if (badDate) fail(`sitemap.xml : date lastmod invalide (${badDate})`);
    else if (lastmods.length) ok(`sitemap.xml : ${lastmods.length} date(s) lastmod valide(s)`);
    if (!/<urlset[^>]+xmlns=["']http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9["']/i.test(sitemap)) fail('sitemap.xml sans espace de noms sitemaps');
}

/* ---------- Cohérence des liens internes des pages (fichiers présents) ---------- */

for (const page of [...REQUIRED_PAGES, ...OPTIONAL_PAGES]) {
    const html = readIf(path.join(DIST, page));
    if (!html) continue;
    const hrefs = [...html.matchAll(/href=["']([^"'#?]+)(?:[?#][^"']*)?["']/gi)].map(m => m[1]);
    const broken = [];
    for (const href of new Set(hrefs)) {
        if (/^(https?:|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
        if (!/\.(html|css|js|png|webp|jpe?g|svg|ico|json|xml)(?:$)/i.test(href)) continue;
        let rel = href.replace(/^\.?\//, '').replace(/^\.\.\//, '');
        if (!rel) continue;
        // Les liens depuis /pages/... ou ./... veulent un fichier de dist/ : on teste la racine et le chemin tel quel.
        const candidates = [path.join(DIST, rel), path.join(DIST, path.basename(rel))];
        if (!candidates.some(c => existsSync(c))) broken.push(href);
    }
    if (broken.length) warn(`${page} : lien(s) interne(s) introuvable(s) dans dist/ : ${broken.slice(0, 5).join(', ')}`);
}

/* ---------- Zéro terme « gradient » dans le code source (palette bleu/blanc/gris/rouge uniquement) ---------- */

const roots = ['src', 'public', 'netlify', 'vite.config.js'];
const scan = target => {
    if (!existsSync(target) || statSync(target).isDirectory()) return 0;
    const text = readFileSync(target, 'utf8');
    return (text.match(/gradient/gi) || []).length;
};
let grad = 0;
const walk = p => {
    if (!existsSync(p)) return;
    const s = statSync(p);
    if (s.isDirectory()) {
        if (path.basename(p) === 'data' || path.basename(p) === 'imgs') return;
        for (const r of readdirSync(p)) walk(path.join(p, r));
    } else if (/\.(js|mjs|html|css|json|toml|txt|xml)$/i.test(p)) {
        grad += scan(p);
    }
};
roots.forEach(r => walk(path.join(ROOT, r)));
if (grad === 0) ok('aucun terme « gradient » dans src/public/netlify/vite.config.js');
else fail(`${grad} occurrence(s) de « gradient »`);

/* ---------- Bilan ---------- */

if (warnings) console.log(`\n${warnings} avertissement(s) — non bloquant(s), à corriger si possible.`);
console.log(errors === 0 ? 'check-seo : OK' : `check-seo : ${errors} erreur(s)`);
process.exitCode = errors === 0 ? 0 : 1;
