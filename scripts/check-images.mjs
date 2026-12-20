// Contrôle des images produits : node scripts/check-images.mjs
// Vérifie que chaque image référencée existe dans public/imgs, signale les webp orphelins (sans rien supprimer),
// et affiche le taux de composants avec image par catégorie.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const IMG_DIR = path.join(PUBLIC_DIR, 'imgs');
const PRODUCT_IMG_DIR = path.join(IMG_DIR, 'products');
const DIST_IMG_DIR = path.join(ROOT, 'dist', 'imgs');

let errors = 0;
const err = msg => { errors++; console.log('ERREUR ' + msg); };

const components = JSON.parse(readFileSync(path.join(ROOT, 'public', 'data', 'components.json'), 'utf8')).components || [];

const referenced = new Set();
const missing = [];
const byCat = new Map();
for (const c of components) {
    const cat = c.category || 'inconnue';
    const row = byCat.get(cat) || { total: 0, withImage: 0 };
    row.total++;
    if (c.image) {
        row.withImage++;
        const rel = String(c.image).replace(/^\/+/, '');
        referenced.add(rel);
        if (!existsSync(path.join(PUBLIC_DIR, rel))) missing.push(`${c.id} : ${c.image}`);
    }
    byCat.set(cat, row);
}

if (missing.length) missing.forEach(m => err(`image référencée manquante : ${m}`));
else console.log(`OK   images référencées : ${referenced.size} fichiers présents dans public/imgs`);

// Images orphelines dans public/imgs/products (avertissement, aucune suppression)
let orphans = [];
if (existsSync(PRODUCT_IMG_DIR)) {
    orphans = readdirSync(PRODUCT_IMG_DIR)
        .filter(f => /\.(webp|png|jpe?g)$/i.test(f))
        .filter(f => !referenced.has(`imgs/products/${f}`));
    if (orphans.length) {
        console.log(`Avertissement : ${orphans.length} image(s) non référencée(s) dans public/imgs/products : ${orphans.slice(0, 15).join(', ')}${orphans.length > 15 ? '…' : ''}`);
    } else {
        console.log('OK   aucune image orpheline dans public/imgs/products');
    }
}

// Contrôle informatif de dist/imgs si le build existe
if (existsSync(DIST_IMG_DIR)) {
    const distMissing = [...referenced].filter(rel => !existsSync(path.join(DIST_IMG_DIR, rel.replace(/^imgs\//, ''))));
    if (distMissing.length) console.log(`Avertissement : ${distMissing.length} image(s) absente(s) de dist/imgs (relancer le build ou la copie des données).`);
    else console.log('OK   images présentes dans dist/imgs');
}

let totalAll = 0, withAll = 0;
console.log('Couverture des images par catégorie :');
for (const [cat, row] of [...byCat.entries()].sort((a, b) => b[1].total - a[1].total)) {
    totalAll += row.total;
    withAll += row.withImage;
    const pct = row.total ? Math.round((row.withImage / row.total) * 100) : 0;
    console.log(`  ${cat.padEnd(12)} ${String(row.withImage).padStart(4)}/${String(row.total).padEnd(4)} (${pct} %)`);
}
const globalPct = totalAll ? Math.round((withAll / totalAll) * 100) : 0;
console.log(`Total : ${withAll}/${totalAll} composants avec image (${globalPct} %).`);

console.log(errors === 0 ? 'check-images : OK (0 image référencée manquante)' : `check-images : ${errors} erreur(s)`);
process.exitCode = errors === 0 ? 0 : 1;
