// Contrôle des liens internes et ancres des pages HTML : node scripts/check-links.mjs
// Vérifie : href="#ancre" (id présent dans la page), href="/x.html" ou "x.html" (fichier présent dans src/pages ou public).
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES_DIR = path.join(ROOT, 'src', 'pages');
const PUBLIC_DIR = path.join(ROOT, 'public');

const pages = readdirSync(PAGES_DIR).filter(f => f.endsWith('.html'));
let errors = 0;
let checked = 0;

for (const file of pages) {
    const html = readFileSync(path.join(PAGES_DIR, file), 'utf8');
    const ids = new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]));
    const hrefs = [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
    let pageErrors = 0;
    for (const raw of hrefs) {
        const href = raw.trim();
        if (!href) continue;
        if (/^(https?:|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
        if (href.includes('{{') || href.includes('${') || href.startsWith('__')) continue;
        if (href.startsWith('#')) {
            if (href === '#') continue;
            checked++;
            if (!ids.has(href.slice(1))) {
                errors++; pageErrors++;
                console.log(`ERREUR ${file} : ancre introuvable ${href}`);
            }
            continue;
        }
        const clean = href.split('#')[0].split('?')[0];
        if (!clean) continue;
        if (clean === '/' || clean === '') {
            checked++;
            if (!existsSync(path.join(PAGES_DIR, 'index.html'))) { errors++; pageErrors++; console.log(`ERREUR ${file} : ${href} (index.html absent)`); }
            continue;
        }
        if (!/\.html?$/i.test(clean)) continue; // autres ressources (css, images, API) hors périmètre
        checked++;
        const rel = clean.replace(/^\.?\//, '');
        const candidates = [
            path.join(PAGES_DIR, rel),
            path.join(PUBLIC_DIR, rel),
            path.join(ROOT, 'dist', rel)
        ];
        if (!candidates.some(p => existsSync(p))) {
            errors++; pageErrors++;
            console.log(`ERREUR ${file} : lien cassé ${href}`);
        }
    }
    console.log(`${pageErrors === 0 ? 'OK  ' : 'ERREUR'} ${file} : ${pageErrors} lien(s) cassé(s)`);
}

console.log(errors === 0 ? `check-links : OK (${checked} liens internes vérifiés sur ${pages.length} pages)` : `check-links : ${errors} erreur(s)`);
process.exitCode = errors === 0 ? 0 : 1;
