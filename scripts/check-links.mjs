// Contrôle des liens du site : node scripts/check-links.mjs [options]
//
// Vérifie par défaut (sans réseau) :
// - href="#ancre" : id présent dans la page ;
// - href="page.html#ancre" : page présente ET ancre présente dans la page cible ;
// - href="/x.html" ou "x.html" : fichier présent dans src/pages, public ou dist ;
// - href="/" : page d'accueil présente.
//
// Options :
//   --external        vérifie aussi les liens http(s) (réseau, HEAD puis GET) ;
//   --timeout=8000    délai max par lien externe en ms (défaut 8000) ;
//   --concurrency=6   nombre de liens externes vérifiés en même temps (défaut 6) ;
//   --ignore=domaine  ignore un domaine ou un préfixe d'URL (répétable, séparé par des virgules) ;
//   --verbose         affiche aussi les redirections et les liens OK ;
//   --help            affiche cette aide.
//
// Code de sortie : 0 si aucun lien cassé, 1 sinon.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES_DIR = path.join(ROOT, 'src', 'pages');
const PUBLIC_DIR = path.join(ROOT, 'public');

/* ---------- Options ---------- */
const argv = process.argv.slice(2);
const argValue = (name) => {
    const prefix = `--${name}=`;
    const hit = argv.find(a => a.startsWith(prefix));
    return hit ? hit.slice(prefix.length) : null;
};
if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage : node scripts/check-links.mjs [--external] [--timeout=8000] [--concurrency=6] [--ignore=domaine] [--verbose]');
    process.exit(0);
}
const CHECK_EXTERNAL = argv.includes('--external');
const VERBOSE = argv.includes('--verbose');
const TIMEOUT_MS = Math.min(60000, Math.max(1000, Number(argValue('timeout')) || 8000));
const CONCURRENCY = Math.min(20, Math.max(1, Number(argValue('concurrency')) || 6));
const ignored = new Set();
const ignoreRaw = argValue('ignore');
if (ignoreRaw) {
    for (const part of ignoreRaw.split(',')) {
        const key = normalizeExternal(part.trim());
        if (key) ignored.add(key);
    }
}
function isIgnored(url) {
    if (!ignored.size) return false;
    let host = '';
    try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* URL invalide */ }
    for (const entry of ignored) {
        if (host === entry || host.endsWith(`.${entry}`) || url.toLowerCase().startsWith(entry)) return true;
    }
    return false;
}
function normalizeExternal(url) {
    const s = String(url || '').trim();
    if (!s) return '';
    try {
        const u = new URL(s);
        if (!/^https?:$/.test(u.protocol)) return '';
        u.hash = '';
        return `${u.protocol}//${u.hostname.replace(/^www\./, '').toLowerCase()}`;
    } catch {
        return s.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    }
}

/* ---------- Pages et identifiants ---------- */
const pages = readdirSync(PAGES_DIR).filter(f => f.endsWith('.html')).sort();
const idsByPage = new Map();
for (const file of pages) {
    const html = readFileSync(path.join(PAGES_DIR, file), 'utf8');
    idsByPage.set(file, new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map(m => m[1])));
}

function pageExists(rel) {
    const clean = rel.replace(/^\.?\//, '');
    return [PAGES_DIR, PUBLIC_DIR, path.join(ROOT, 'dist')].some(dir => existsSync(path.join(dir, clean)));
}

function decodeAnchor(raw) {
    const value = String(raw || '').replace(/&amp;/g, '&').trim();
    try { return decodeURIComponent(value); } catch { return value; }
}

/* ---------- Liens internes ---------- */
let internalChecked = 0;
let errors = 0;
const external = new Map(); // url -> [{ page, raw }]

for (const file of pages) {
    const html = readFileSync(path.join(PAGES_DIR, file), 'utf8');
    const ids = idsByPage.get(file);
    const hrefs = [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
    let pageErrors = 0;
    let pageChecked = 0;
    const report = message => {
        errors++; pageErrors++;
        console.log(`ERREUR ${file} : ${message}`);
    };
    for (const raw of hrefs) {
        const href = raw.trim();
        if (!href) continue;
        if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) continue;
        if (href.includes('{{') || href.includes('${') || href.startsWith('__')) continue;
        if (/^https?:/i.test(href)) {
            if (CHECK_EXTERNAL) {
                const list = external.get(href) || [];
                list.push({ page: file, raw: href });
                external.set(href, list);
            }
            continue;
        }
        if (href.startsWith('//')) continue; // URL sans protocole : hors périmètre
        if (href.startsWith('#')) {
            if (href === '#') continue;
            internalChecked++; pageChecked++;
            const anchor = decodeAnchor(href.slice(1));
            if (!ids.has(anchor)) report(`ancre introuvable ${href}`);
            continue;
        }
        const hashAt = href.indexOf('#');
        const anchorPart = hashAt >= 0 ? href.slice(hashAt + 1) : '';
        const clean = (hashAt >= 0 ? href.slice(0, hashAt) : href).split('?')[0];
        if (!clean) {
            if (anchorPart) {
                internalChecked++; pageChecked++;
                if (!ids.has(decodeAnchor(anchorPart))) report(`ancre introuvable #${anchorPart}`);
            }
            continue;
        }
        if (clean === '/') {
            internalChecked++; pageChecked++;
            if (!pageExists('index.html')) report(`${href} (index.html absent)`);
            continue;
        }
        if (!/\.html?$/i.test(clean)) continue; // autres ressources (css, images, API) hors périmètre
        internalChecked++; pageChecked++;
        const rel = clean.replace(/^\.?\//, '');
        const target = pages.find(p => p.toLowerCase() === path.basename(rel).toLowerCase() && (rel.includes('/') === false || rel.toLowerCase().endsWith(p.toLowerCase())));
        if (!pageExists(rel)) {
            report(`lien cassé ${href}`);
            continue;
        }
        if (anchorPart && target) {
            const targetIds = idsByPage.get(target);
            if (targetIds && !targetIds.has(decodeAnchor(anchorPart))) {
                report(`ancre introuvable ${href} (absente de ${target})`);
            }
        }
    }
    console.log(`${pageErrors === 0 ? 'OK  ' : 'ERREUR'} ${file} : ${pageErrors} lien(s) cassé(s) sur ${pageChecked} lien(s) interne(s)`);
}

/* ---------- Liens externes (optionnel) ---------- */
let externalChecked = 0;
let externalErrors = 0;
let redirects = 0;
let timeouts = 0;
const externalFailures = [];

async function checkExternal(url, sources) {
    if (isIgnored(url)) return;
    externalChecked++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const headers = {
        'user-agent': 'HelPConfigBot/1.0 (+https://helpconfig.netlify.app; verification des liens)',
        accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8'
    };
    try {
        let res = await fetch(url, { method: 'HEAD', redirect: 'follow', headers, signal: controller.signal });
        if (res.status === 405 || res.status === 501) {
            res = await fetch(url, { method: 'GET', redirect: 'follow', headers, signal: controller.signal });
        }
        const status = res.status;
        const finalUrl = res.url;
        if (res.body && typeof res.body.cancel === 'function') {
            try { await res.body.cancel(); } catch { /* flux déjà consommé */ }
        }
        if (res.redirected && finalUrl && finalUrl.split('#')[0] !== url.split('#')[0]) {
            redirects++;
            if (VERBOSE) console.log(`REDIRECTION ${url} -> ${finalUrl} (${status})`);
        }
        if (status >= 400) {
            externalErrors++;
            externalFailures.push({ url, status, reason: `HTTP ${status}`, pages: sources.map(s => s.page) });
            console.log(`ERREUR externe : ${url} -> HTTP ${status} (${sources.map(s => s.page).join(', ')})`);
        } else if (VERBOSE) {
            console.log(`OK externe : ${url} (${status})${res.redirected && finalUrl ? ` -> ${finalUrl}` : ''}`);
        }
    } catch (error) {
        if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            timeouts++;
            externalErrors++;
            externalFailures.push({ url, status: 0, reason: `délai dépassé (${TIMEOUT_MS} ms)`, pages: sources.map(s => s.page) });
            console.log(`ERREUR externe : ${url} -> délai dépassé (${TIMEOUT_MS} ms)`);
        } else {
            externalErrors++;
            const reason = (error && error.message) ? error.message : 'erreur réseau';
            externalFailures.push({ url, status: 0, reason, pages: sources.map(s => s.page) });
            console.log(`ERREUR externe : ${url} -> ${reason}`);
        }
    } finally {
        clearTimeout(timer);
    }
}

if (CHECK_EXTERNAL && external.size) {
    const entries = [...external.entries()];
    let next = 0;
    const worker = async () => {
        while (next < entries.length) {
            const [url, sources] = entries[next++];
            await checkExternal(url, sources);
        }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, entries.length) }, () => worker()));
}

/* ---------- Rapport final ---------- */
console.log('');
const lines = [
    `Pages analysées : ${pages.length}`,
    `Liens internes vérifiés : ${internalChecked} (${errors} erreur${errors > 1 ? 's' : ''})`
];
if (CHECK_EXTERNAL) {
    lines.push(`Liens externes uniques vérifiés : ${externalChecked} (${externalErrors} erreur${externalErrors > 1 ? 's' : ''}, ${timeouts} délai dépassé, ${redirects} redirection${redirects > 1 ? 's' : ''})`);
} else {
    lines.push('Liens externes : non vérifiés (ajoute --external pour les contrôler)');
}
for (const line of lines) console.log(line);
if (externalFailures.length) {
    console.log('Échecs externes :');
    for (const f of externalFailures.slice(0, 30)) console.log(`  - ${f.url} : ${f.reason}`);
    if (externalFailures.length > 30) console.log(`  … et ${externalFailures.length - 30} autre(s).`);
}
const totalErrors = errors + externalErrors;
console.log(totalErrors === 0
    ? `check-links : OK (${internalChecked} lien(s) interne(s)${CHECK_EXTERNAL ? `, ${externalChecked} lien(s) externe(s)` : ''} sur ${pages.length} page(s))`
    : `check-links : ${totalErrors} erreur(s)`);
process.exitCode = totalErrors === 0 ? 0 : 1;
