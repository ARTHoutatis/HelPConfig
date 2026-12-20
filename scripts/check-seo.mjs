// Contrôle SEO et style après build : node scripts/check-seo.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
let errors = 0;
const ok = msg => console.log('OK   ' + msg);
const fail = msg => { errors++; console.log('ERREUR ' + msg); };

for (const file of ['robots.txt', 'sitemap.xml', 'og-image.png', 'index.html', 'documentation.html', 'configurateur.html', 'news.html']) {
    if (existsSync(path.join(DIST, file))) ok(`dist/${file} présent`);
    else fail(`dist/${file} absent`);
}

const REQUIRED_PAGES = ['index.html', 'documentation.html', 'configurateur.html', 'news.html'];
const OPTIONAL_PAGES = ['mentions-legales.html', 'confidentialite.html', 'a-propos.html'];
for (const page of OPTIONAL_PAGES) {
    if (existsSync(path.join(DIST, page))) ok(`dist/${page} présent`);
    else console.log(`Avertissement : dist/${page} absent (page légale pas encore générée)`);
}

for (const page of [...REQUIRED_PAGES, ...OPTIONAL_PAGES]) {
    const file = path.join(DIST, page);
    if (!existsSync(file)) continue;
    const html = readFileSync(file, 'utf8');
    if (/<link rel="canonical" href="https?:\/\/[^"]+"/.test(html)) ok(`${page} canonical`);
    else fail(`${page} sans canonical`);
    if (/<meta property="og:image" content="https?:\/\/[^"]+"/.test(html)) ok(`${page} og:image`);
    else fail(`${page} sans og:image`);
    if (/<meta name="twitter:card" content="summary_large_image"/.test(html)) ok(`${page} twitter:card`);
    else fail(`${page} sans twitter:card summary_large_image`);
    if (!html.includes('__SITE_URL__')) ok(`${page} URL de site remplacée`);
    else fail(`${page} contient encore __SITE_URL__`);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    if (blocks.length) {
        let valid = true;
        for (const b of blocks) {
            try { JSON.parse(b[1]); } catch { valid = false; }
        }
        if (valid) ok(`${page} JSON-LD valide (${blocks.length})`);
        else fail(`${page} JSON-LD invalide`);
    } else {
        fail(`${page} sans JSON-LD`);
    }
}

const robots = existsSync(path.join(DIST, 'robots.txt')) ? readFileSync(path.join(DIST, 'robots.txt'), 'utf8') : '';
if (/Sitemap:\s*https?:\/\/\S+\/sitemap\.xml/.test(robots)) ok('robots.txt pointe vers le sitemap');
else fail('robots.txt sans Sitemap valide');
const sitemap = existsSync(path.join(DIST, 'sitemap.xml')) ? readFileSync(path.join(DIST, 'sitemap.xml'), 'utf8') : '';
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
if (locs.length >= 4 && locs.every(u => /^https?:\/\//.test(u))) ok(`sitemap.xml : ${locs.length} URL`);
else fail('sitemap.xml incomplet');

// Zéro terme « gradient » dans le code source (palette bleu/blanc/gris/rouge uniquement)
const roots = ['src', 'public', 'netlify', 'vite.config.js'];
const scan = target => {
    if (!existsSync(target)) return 0;
    const stat = readFileSync(target);
    return (stat.toString('utf8').match(/gradient/gi) || []).length;
};
let grad = 0;
const { statSync, readdirSync } = await import('node:fs');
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

console.log(errors === 0 ? 'check-seo : OK' : `check-seo : ${errors} erreur(s)`);
process.exitCode = errors === 0 ? 0 : 1;
