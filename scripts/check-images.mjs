// Contrôle des images produits : bun scripts/check-images.mjs
// Vérifie que chaque image référencée existe dans public/imgs, que son fichier est valide
// (taille, format réel, extension), signale les images orphelines, les doublons de contenu
// et les images absentes de dist/imgs, sans jamais rien supprimer ni modifier.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const IMG_DIR = path.join(PUBLIC_DIR, 'imgs');
const PRODUCT_IMG_DIR = path.join(IMG_DIR, 'products');
const DIST_IMG_DIR = path.join(ROOT, 'dist', 'imgs');

// Bornes de taille d'une vignette produit (octets) : trop petite = image cassée ou remplacement,
// trop grosse = image non optimisée.
const MIN_IMAGE_BYTES = 400;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_EXT_RE = /\.(webp|png|jpe?g|avif)$/i;

let errors = 0;
const err = msg => { errors++; console.log('ERREUR ' + msg); };
let warnings = 0;
const warn = msg => { warnings++; console.log('Avertissement : ' + msg); };

// Détecte le format réel d'un fichier à partir de ses premiers octets.
function sniffImageFormat(filePath) {
    let buf;
    try {
        const fd = readFileSync(filePath);
        buf = fd.subarray(0, 16);
    } catch {
        return null;
    }
    if (!buf || buf.length < 4) return null;
    if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'avif';
    return null;
}

function extGroup(ext) {
    const e = String(ext || '').toLowerCase();
    if (e === 'jpeg') return 'jpg';
    return e;
}

function formatOfExt(ext) {
    const e = extGroup(ext);
    if (e === 'jpg' || e === 'jpeg') return 'jpg';
    if (e === 'webp' || e === 'png' || e === 'avif') return e;
    return null;
}

const componentsPath = path.join(ROOT, 'public', 'data', 'components.json');
let components = [];
try {
    const raw = JSON.parse(readFileSync(componentsPath, 'utf8'));
    components = Array.isArray(raw.components) ? raw.components : [];
} catch (error) {
    err(`components.json illisible : ${error.message}`);
}

const referenced = new Set();            // chemins relatifs normalisés (imgs/...)
const usersByImage = new Map();          // chemin -> ids de composants
const missing = [];
const invalid = [];
const hashByFile = new Map();            // empreinte -> chemins (doublons de contenu)
const formatCount = new Map();
const byCat = new Map();

for (const c of components) {
    const cat = c.category || 'inconnue';
    const row = byCat.get(cat) || { total: 0, withImage: 0, missing: 0 };
    row.total++;
    if (c.image) {
        row.withImage++;
        const image = String(c.image);
        // Chemin attendu : /imgs/... sans sortie de public/, ni URL externe.
        const rel = image.replace(/^\/+/, '');
        const normalized = path.posix.normalize(rel);
        if (/^[a-z]+:\/\//i.test(image) || normalized.startsWith('..') || !normalized.startsWith('imgs/')) {
            invalid.push(`${c.id} : ${image}`);
            row.missing++;
            byCat.set(cat, row);
            continue;
        }
        referenced.add(normalized);
        if (!usersByImage.has(normalized)) usersByImage.set(normalized, []);
        usersByImage.get(normalized).push(c.id);
        const abs = path.join(PUBLIC_DIR, normalized);
        if (!existsSync(abs)) {
            missing.push(`${c.id} : ${image}`);
            row.missing++;
        } else {
            let size = 0;
            try { size = statSync(abs).size; } catch { size = 0; }
            if (size < MIN_IMAGE_BYTES) err(`image trop petite (${size} octets) pour ${c.id} : ${image}`);
            if (size > MAX_IMAGE_BYTES) err(`image trop lourde (${size} octets) pour ${c.id} : ${image}`);
            const ext = path.extname(normalized);
            const expected = formatOfExt(ext);
            const actual = sniffImageFormat(abs);
            if (!actual) err(`fichier image illisible ou format inconnu : ${image} (${c.id})`);
            else if (expected && expected !== actual) err(`extension ${ext} mais contenu ${actual} : ${image} (${c.id})`);
            if (actual) formatCount.set(actual, (formatCount.get(actual) || 0) + 1);
            // Empreinte du contenu pour repérer les doublons exacts (avertissement, pas erreur).
            try {
                const digest = createHash('sha256').update(readFileSync(abs)).digest('hex');
                if (!hashByFile.has(digest)) hashByFile.set(digest, []);
                hashByFile.get(digest).push({ rel: normalized, id: c.id });
            } catch { /* lecture impossible : déjà signalée plus haut */ }
        }
    }
    byCat.set(cat, row);
}

invalid.forEach(m => err(`chemin d'image invalide ou hors public/imgs : ${m}`));
if (missing.length) missing.forEach(m => err(`image référencée manquante : ${m}`));
else console.log(`OK   images référencées : ${referenced.size} fichier(s) présent(s) dans public/imgs`);

// Images partagées par plusieurs composants (possible si un même visuel est réutilisé).
let sharedCount = 0;
for (const [rel, ids] of usersByImage) {
    if (ids.length > 1) {
        sharedCount++;
        if (sharedCount <= 10) warn(`image utilisée par ${ids.length} composants : ${rel} (${ids.slice(0, 4).join(', ')}${ids.length > 4 ? '…' : ''})`);
    }
}
if (sharedCount > 10) warn(`… et ${sharedCount - 10} autre(s) image(s) partagée(s) entre plusieurs composants.`);

// Doublons exacts de contenu (même fichier copié sous plusieurs noms).
const dupGroups = [...hashByFile.values()].filter(list => list.length > 1);
if (dupGroups.length) {
    const sample = dupGroups.slice(0, 8).map(list => list.map(x => x.id).join(' = ')).join(' | ');
    warn(`${dupGroups.length} groupe(s) d'images au contenu identique : ${sample}${dupGroups.length > 8 ? ' …' : ''}`);
} else {
    console.log('OK   aucune image en double (contenu identique)');
}

// Images orphelines dans public/imgs/products ou ailleurs dans public/imgs (avertissement, aucune suppression)
let orphans = [];
if (existsSync(PRODUCT_IMG_DIR)) {
    orphans = readdirSync(PRODUCT_IMG_DIR)
        .filter(f => IMAGE_EXT_RE.test(f))
        .map(f => `imgs/products/${f}`)
        .filter(rel => !referenced.has(rel));
    if (orphans.length) {
        console.log(`Avertissement : ${orphans.length} image(s) non référencée(s) dans public/imgs/products : ${orphans.slice(0, 15).join(', ')}${orphans.length > 15 ? '…' : ''}`);
    } else {
        console.log('OK   aucune image orpheline dans public/imgs/products');
    }
} else {
    console.log('Information : dossier public/imgs/products absent (aucune image produit locale).');
}

// Fichiers non image dans le dossier des vignettes (utile pour repérer un fichier parasite).
if (existsSync(PRODUCT_IMG_DIR)) {
    const otherFiles = readdirSync(PRODUCT_IMG_DIR).filter(f => !IMAGE_EXT_RE.test(f) && !f.startsWith('.'));
    if (otherFiles.length) warn(`${otherFiles.length} fichier(s) non image dans public/imgs/products : ${otherFiles.slice(0, 10).join(', ')}`);
}

// Contrôle informatif de dist/imgs si le build existe : images manquantes ou désynchronisées.
if (existsSync(DIST_IMG_DIR)) {
    const distMissing = [...referenced].filter(rel => !existsSync(path.join(DIST_IMG_DIR, rel.replace(/^imgs\//, ''))));
    if (distMissing.length) warn(`${distMissing.length} image(s) absente(s) de dist/imgs (relancer le build ou la copie des données).`);
    else console.log('OK   images présentes dans dist/imgs');
    let outOfSync = 0;
    for (const rel of referenced) {
        const src = path.join(PUBLIC_DIR, rel);
        const dst = path.join(DIST_IMG_DIR, rel.replace(/^imgs\//, ''));
        if (!existsSync(src) || !existsSync(dst)) continue;
        try {
            const a = statSync(src);
            const b = statSync(dst);
            if (a.size !== b.size || a.mtimeMs > b.mtimeMs + 1000) outOfSync++;
        } catch { /* ignoré */ }
    }
    if (outOfSync) warn(`${outOfSync} image(s) de dist/imgs semblent plus anciennes ou différentes de public/imgs.`);
    else if (!distMissing.length) console.log('OK   images de dist/imgs à jour');
}

let totalAll = 0, withAll = 0;
console.log('Couverture des images par catégorie :');
for (const [cat, row] of [...byCat.entries()].sort((a, b) => b[1].total - a[1].total)) {
    totalAll += row.total;
    withAll += row.withImage;
    const pct = row.total ? Math.round((row.withImage / row.total) * 100) : 0;
    console.log(`  ${cat.padEnd(12)} ${String(row.withImage).padStart(4)}/${String(row.total).padEnd(4)} (${pct} %${row.missing ? `, ${row.missing} manquante(s)` : ''})`);
}
const globalPct = totalAll ? Math.round((withAll / totalAll) * 100) : 0;
console.log(`Total : ${withAll}/${totalAll} composants avec image (${globalPct} %).`);
if (formatCount.size) {
    console.log('Formats réels : ' + [...formatCount.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
}

const noImage = totalAll - withAll;
if (noImage > 0) console.log(`Information : ${noImage} composant(s) sans image (la fiche s'affiche sans vignette).`);
console.log(errors === 0 ? `check-images : OK (0 erreur, ${warnings} avertissement(s))` : `check-images : ${errors} erreur(s), ${warnings} avertissement(s)`);
process.exitCode = errors === 0 ? 0 : 1;
